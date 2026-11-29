import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlotsHandler } from '../server/plots.js';

const endpoint = 'https://script.google.com/macros/s/EXAMPLE_DEPLOYMENT/exec';
const rows = [[8, 'Example client', 'Example city', 100, 1076.39, 1000, 1_000_000, 400_000, 600_000, 250_000, 300_000, 550_000, 150_000, 300_000, 450_000, '', '', '', '', '']];
const spreadsheetId = 'EXAMPLE_SPREADSHEET_ID_FOR_TESTS';
const env = { NODE_ENV: 'development', NISARG_ALLOW_LOCAL_READS: 'true', PLOTS_APPS_SCRIPT_URL: endpoint, PLOTS_SPREADSHEET_ID: spreadsheetId };
const request = method => new Request('http://localhost:5173/api/plots', { method });

test('unconfigured API refuses reads before contacting Google', async () => {
  let called = false;
  const handler = createPlotsHandler({ env: {}, fetcher: async () => { called = true; } });
  assert.equal((await handler(request('GET'))).status, 503);
  assert.equal(called, false);
});

test('every write method is refused before contacting Google', async () => {
  let calls = 0;
  const handler = createPlotsHandler({ env, fetcher: async () => { calls++; } });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await handler(request(method))).status, 405);
  assert.equal(calls, 0);
});

test('valid reads preserve aggregate receipts and do not invent transactions', async () => {
  const handler = createPlotsHandler({ env, now: () => new Date('2026-11-29T00:00:00Z'), fetcher: async (url, options) => {
    assert.equal(url, endpoint);
    assert.equal(options.method, 'GET');
    return Response.json(rows);
  } });
  const result = await handler(request('GET'));
  assert.equal(result.status, 200);
  assert.match(result.headers.get('cache-control'), /no-store/);
  const body = await result.json();
  assert.equal(body.ok, true);
  assert.equal(body.source.readOnly, true);
  assert.equal(body.source.spreadsheetId, spreadsheetId);
  assert.equal(body.plots.length, 1);
  assert.equal(body.plots[0].financials.aggregateReceivedCheque, 250_000);
  assert.equal(body.plots[0].financials.aggregateReceivedCash, 300_000);
  assert.equal(body.plots[0].financials.paymentHistory.length, 0);
  assert.equal(body.loadedAt, '2026-11-29T00:00:00.000Z');
});

test('Google sign-in HTML is reported as an error', async () => {
  const handler = createPlotsHandler({ env, fetcher: async () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } }) });
  const result = await handler(request('GET'));
  assert.equal(result.status, 502);
  assert.equal((await result.json()).code, 'BACKEND_AUTH_REQUIRED');
});

test('custom domains and local production are closed without app authentication', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return Response.json(rows); };
  const deployed = createPlotsHandler({ env: { ...env, VERCEL: '1', NISARG_API_ACCESS_MODE: 'vercel-protected' }, fetcher });
  assert.equal((await deployed(new Request('https://example.com/api/plots'))).status, 503);
  const localProduction = createPlotsHandler({ env: { ...env, NODE_ENV: 'production' }, fetcher });
  assert.equal((await localProduction(request('GET'))).status, 503);
  assert.equal(calls, 0);
});

test('configured protected Vercel host can read', async () => {
  const handler = createPlotsHandler({ env: { ...env, VERCEL: '1', NISARG_API_ACCESS_MODE: 'vercel-protected' }, fetcher: async () => Response.json(rows) });
  assert.equal((await handler(new Request('https://example-preview.vercel.app/api/plots'))).status, 200);
});

test('only the configured Google Apps Script endpoint is accepted', async () => {
  let called = false;
  const handler = createPlotsHandler({ env: { ...env, PLOTS_APPS_SCRIPT_URL: 'https://example.com/private' }, fetcher: async () => { called = true; } });
  assert.equal((await handler(request('GET'))).status, 503);
  assert.equal(called, false);
});

test('missing or invalid spreadsheet configuration refuses reads before contacting Google', async () => {
  let calls = 0;
  for (const value of [undefined, '', 'https://example.com/sheet', '../invalid']) {
    const handler = createPlotsHandler({ env: { ...env, PLOTS_SPREADSHEET_ID: value }, fetcher: async () => { calls++; } });
    const response = await handler(request('GET'));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'CONNECTION_NOT_CONFIGURED');
  }
  assert.equal(calls, 0);
});
