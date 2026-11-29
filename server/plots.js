import { normalizePlotRows } from '../src/sheet-adapter.js';

const responseHeaders = { 'Cache-Control': 'private, no-store, max-age=0', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers: responseHeaders });

function canRead(request, env) {
  const hostname = new URL(request.url).hostname;
  // The existing project's Vercel Authentication gate protects its vercel.app
  // deployments. Custom domains are intentionally refused until app auth exists.
  if (env.VERCEL === '1') return env.NISARG_API_ACCESS_MODE === 'vercel-protected' && hostname.endsWith('.vercel.app');
  return env.NODE_ENV !== 'production' && env.NISARG_ALLOW_LOCAL_READS === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

function endpointFrom(env) {
  if (!env.PLOTS_APPS_SCRIPT_URL) return null;
  const url = new URL(env.PLOTS_APPS_SCRIPT_URL);
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname) || url.username || url.password || url.search || url.hash) throw new Error('Invalid Apps Script URL');
  return url.href;
}

async function limitedText(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty upstream response');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2_000_000) { await reader.cancel(); throw new Error('Upstream response too large'); }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function createPlotsHandler({ env = process.env, fetcher = fetch, now = () => new Date() } = {}) {
  return async function handle(request) {
    if (request.method !== 'GET') return new Response(JSON.stringify({ ok: false, error: 'This connection is read-only. Saving is not enabled.' }), { status: 405, headers: { ...responseHeaders, Allow: 'GET', 'Content-Type': 'application/json' } });
    if (!canRead(request, env)) return json({ ok: false, code: 'ACCESS_NOT_CONFIGURED', error: 'The live data connection needs protected server configuration.' }, 503);
    let endpoint;
    try { endpoint = endpointFrom(env); } catch { return json({ ok: false, code: 'CONNECTION_NOT_CONFIGURED', error: 'The plots connection URL is not configured correctly.' }, 503); }
    if (!endpoint) return json({ ok: false, code: 'CONNECTION_NOT_CONFIGURED', error: 'The plots connection URL has not been configured.' }, 503);
    const spreadsheetId = env.PLOTS_SPREADSHEET_ID;
    if (typeof spreadsheetId !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(spreadsheetId)) return json({ ok: false, code: 'CONNECTION_NOT_CONFIGURED', error: 'The source spreadsheet has not been configured.' }, 503);
    try {
      const response = await fetcher(endpoint, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) return json({ ok: false, code: 'BACKEND_UNAVAILABLE', error: 'The plots backend could not be read. Please retry.' }, 502);
      if (!response.headers.get('content-type')?.includes('application/json')) return json({ ok: false, code: 'BACKEND_AUTH_REQUIRED', error: 'The plots backend returned a sign-in page or a non-JSON response. Its deployment needs checking.' }, 502);
      const rows = JSON.parse(await limitedText(response));
      const loadedAt = now().toISOString();
      const { plots, warnings } = normalizePlotRows(rows, { spreadsheetId, loadedAt });
      return json({ ok: true, plots, warnings, loadedAt, source: { spreadsheetId, sheetName: 'Plot Master', readOnly: true } });
    } catch (error) {
      console.error('Plots read failed', { type: error?.name || 'Error' });
      return json({ ok: false, code: 'READ_FAILED', error: 'The Sheet could not be loaded or its data format needs checking. Existing records have not been changed.' }, 502);
    }
  };
}

export const handlePlots = createPlotsHandler();
