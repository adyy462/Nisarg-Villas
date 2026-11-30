import { createHmac, randomUUID } from 'node:crypto';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' };
const OPERATIONS = new Set(['plot.create', 'plot.update', 'plot.archive', 'payment.save', 'payment.void', 'opening.adjust', 'ledger.configure', 'enquiry.save', 'enquiry.archive', 'expenditure.save', 'expenditure.void', 'document.link', 'document.unlink', 'document.upload']);
const IDENTIFIER = /^[A-Za-z0-9_-]{8,100}$/;
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const json = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });
const fail = (code, error, status = 400) => json({ ok: false, code, error }, status);

function configuration(request, env) {
  const url = new URL(request.url);
  if (env.VERCEL === '1') {
    // This assertion is enabled only after the deployment's external Vercel
    // Authentication gate has been verified for ALL deployments, including production.
    if (env.NISARG_API_ACCESS_MODE !== 'vercel-protected' || !url.hostname.endsWith('.vercel.app')) throw new Error('ACCESS_NOT_CONFIGURED');
    if (env.VERCEL_ENV === 'production' && env.NISARG_ENVIRONMENT !== 'production') throw new Error('ENVIRONMENT_MISMATCH');
    if (env.VERCEL_ENV !== 'production' && env.NISARG_ENVIRONMENT !== 'test') throw new Error('ENVIRONMENT_MISMATCH');
  } else if (env.NODE_ENV === 'production' || env.NISARG_ALLOW_LOCAL_READS !== 'true' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || env.NISARG_ENVIRONMENT !== 'test') {
    throw new Error('ACCESS_NOT_CONFIGURED');
  }
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(env.PLOTS_SPREADSHEET_ID || '') || !/^[a-f0-9]{64}$/.test(env.PLOTS_API_SECRET || '') || !['test', 'production'].includes(env.NISARG_ENVIRONMENT)) throw new Error('CONNECTION_NOT_CONFIGURED');
  let endpoint;
  try { endpoint = new URL(env.PLOTS_APPS_SCRIPT_URL); } catch { throw new Error('CONNECTION_NOT_CONFIGURED'); }
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'script.google.com' || endpoint.port || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('CONNECTION_NOT_CONFIGURED');
  return { endpoint: endpoint.href, secret: env.PLOTS_API_SECRET, spreadsheetId: env.PLOTS_SPREADSHEET_ID, environment: env.NISARG_ENVIRONMENT };
}

async function readLimitedBody(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error('BODY_TOO_LARGE'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function signEnvelope(payload, requestId, secret, issuedAt = Date.now()) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', secret).update(`2.${requestId}.${issuedAt}.${encoded}`).digest('base64url');
  return { protocol: 2, requestId, issuedAt, payload: encoded, signature };
}

function validateState(state, config) {
  if (state?.ok !== true || state.schemaVersion !== 2 || !IDENTIFIER.test(state.revision || '') || !Number.isFinite(Date.parse(state.loadedAt || '')) || !Array.isArray(state.plots) || !Array.isArray(state.enquiries) || !Array.isArray(state.expenditures)) throw new Error('INVALID_BACKEND_RESPONSE');
  if (state.source?.spreadsheetId !== config.spreadsheetId || state.source?.environment !== config.environment || state.source?.sheetName !== 'Plot Master') throw new Error('SOURCE_MISMATCH');
  if (state.plots.length > 5000 || !state.plots.every(p => p && typeof p.id === 'string' && Number.isSafeInteger(p.plotNo) && p.client && p.financials && Array.isArray(p.financials.paymentHistory))) throw new Error('INVALID_BACKEND_RESPONSE');
  if (!state.capabilities || typeof state.capabilities.write !== 'boolean' || state.source.readOnly !== !state.capabilities.write) throw new Error('INVALID_BACKEND_RESPONSE');
  return state;
}

function errorResponse(error) {
  const messages = {
    ACCESS_NOT_CONFIGURED: 'Private application access has not been configured.',
    ENVIRONMENT_MISMATCH: 'The deployment and backend environments do not match.',
    CONNECTION_NOT_CONFIGURED: 'The secure Sheet connection needs its server configuration.',
    SOURCE_MISMATCH: 'The backend returned a different workbook or environment. No data was accepted.',
    BACKEND_AUTH_REQUIRED: 'The Sheet backend requires authorization or returned a sign-in page.',
    INVALID_BACKEND_RESPONSE: 'The Sheet backend returned an unexpected response.',
    BACKEND_UNAVAILABLE: 'The Sheet backend is temporarily unavailable. Please retry.',
    BODY_TOO_LARGE: 'The request or response exceeds the supported size.',
    TIMEOUT: 'The request timed out. A save may already have completed; retry the same submission to check its acknowledgement.'
  };
  const code = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'TIMEOUT' : (messages[error?.message] ? error.message : 'BACKEND_UNAVAILABLE');
  const status = ['ACCESS_NOT_CONFIGURED', 'CONNECTION_NOT_CONFIGURED', 'ENVIRONMENT_MISMATCH'].includes(code) ? 503 : code === 'BODY_TOO_LARGE' ? 413 : code === 'TIMEOUT' ? 504 : 502;
  return fail(code, messages[code], status);
}

function backendError(result, expectedSave) {
  const code = typeof result?.code === 'string' ? result.code : 'BACKEND_FAILURE';
  const conflicts = ['REVISION_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'RECONCILIATION_REQUIRED', 'ARCHIVED_PLOT', 'ARCHIVED_ENQUIRY', 'ALREADY_EXISTS'];
  const validation = ['INVALID_REQUEST', 'VALIDATION_ERROR', 'NOT_FOUND', 'FILE_NOT_MANAGED', 'UPLOAD_REQUIRED'];
  const unavailable = ['BUSY', 'NOT_CONFIGURED', 'SETUP_REQUIRED', 'UPLOAD_NOT_CONFIGURED', 'WRITES_DISABLED', 'SCHEMA_MISMATCH', 'INVALID_STATE', 'MIGRATION_REQUIRED', 'LIMIT_REACHED', 'NOT_INITIALIZED', 'CONFIGURATION_ERROR', 'READ_ONLY', 'TARGET_MISMATCH'];
  const status = conflicts.includes(code) ? 409 : validation.includes(code) ? 400 : unavailable.includes(code) ? 503 : code === 'FILE_TOO_LARGE' ? 413 : 502;
  const message = typeof result?.error === 'string' ? result.error : typeof result?.message === 'string' ? result.message : 'The backend could not complete this request.';
  const uncommitted = result.saveStatus === 'not_committed' && expectedSave &&
    result.requestId === expectedSave.requestId && result.schemaVersion === 2 &&
    result.spreadsheetId === expectedSave.spreadsheetId && result.environment === expectedSave.environment;
  return json({
    ok: false, code, error: message.slice(0, 500),
    ...(uncommitted ? { saveStatus: 'not_committed', requestId: result.requestId } : {})
  }, status);
}

function fileSignature(bytes, mimeType) {
  if (mimeType === 'application/pdf') return bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimeType === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return mimeType === 'image/webp' && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
}

export function createWorkspaceHandlers({ env = process.env, fetcher = fetch, now = Date.now, uuid = randomUUID } = {}) {
  const actor = () => ({ type: 'vercel-deployment', deployment: env.VERCEL_URL || 'local-test' });
  async function callBackend(config, payload, requestId = uuid()) {
    // Bind the destination before the backend can read or mutate it. Both this
    // target and the actor come from validated server configuration, not clients.
    const target = { spreadsheetId: config.spreadsheetId, environment: config.environment };
    const body = JSON.stringify(signEnvelope({ ...payload, target, actor: actor() }, requestId, config.secret, now()));
    const response = await fetcher(config.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body, redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(50000) });
    if (!response.ok) throw new Error('BACKEND_UNAVAILABLE');
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('BACKEND_AUTH_REQUIRED');
    const raw = await readLimitedBody(response, 10_000_000);
    let result;
    try { result = JSON.parse(raw); } catch { throw new Error('INVALID_BACKEND_RESPONSE'); }
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') throw new Error('INVALID_BACKEND_RESPONSE');
    return result;
  }

  async function state(request) {
    if (request.method !== 'GET') return fail('METHOD_NOT_ALLOWED', 'Use GET to load the workspace.', 405);
    try {
      const config = configuration(request, env);
      const result = await callBackend(config, { action: 'readState' });
      if (!result.ok) return backendError(result);
      return json(validateState(result.state || result, config));
    } catch (error) { return errorResponse(error); }
  }

  async function mutate(request) {
    if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 'Use POST to save a change.', 405);
    try {
      const config = configuration(request, env);
      const origin = request.headers.get('origin');
      if (!origin || origin !== new URL(request.url).origin || (request.headers.get('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) return fail('ORIGIN_NOT_ALLOWED', 'Save requests must come from this application.', 403);
      if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail('INVALID_REQUEST', 'A JSON save request is required.', 415);
      let input;
      try { input = JSON.parse(await readLimitedBody(request, 3_100_000)); } catch (error) { if (error.message === 'BODY_TOO_LARGE') throw error; return fail('INVALID_REQUEST', 'The save request is not valid JSON.'); }
      if (!input || Array.isArray(input) || Object.keys(input).some(k => !['requestId', 'revision', 'operation', 'payload'].includes(k)) || !IDENTIFIER.test(input.requestId || '') || !IDENTIFIER.test(input.revision || '') || !OPERATIONS.has(input.operation) || !input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) return fail('INVALID_REQUEST', 'The save request has missing or unsupported fields.');
      const result = await callBackend(config, { action: 'mutate', revision: input.revision, operation: input.operation, payload: input.payload }, input.requestId);
      if (!result.ok) return backendError(result, { requestId: input.requestId, spreadsheetId: config.spreadsheetId, environment: config.environment });
      if (result.requestId !== input.requestId) throw new Error('INVALID_BACKEND_RESPONSE');
      const canonical = validateState(result.state, config);
      if (result.revision !== canonical.revision) throw new Error('INVALID_BACKEND_RESPONSE');
      return json({ ok: true, requestId: result.requestId, revision: result.revision, replayed: result.replayed === true, state: canonical });
    } catch (error) { return errorResponse(error); }
  }

  async function file(request) {
    if (request.method !== 'GET') return fail('METHOD_NOT_ALLOWED', 'Use GET to download a document.', 405);
    try {
      const config = configuration(request, env);
      const id = new URL(request.url).searchParams.get('documentId');
      if (!DOCUMENT_ID.test(id || '')) return fail('INVALID_REQUEST', 'A valid attached document ID is required.');
      const result = await callBackend(config, { action: 'readFile', documentId: id });
      if (!result.ok) return backendError(result);
      if (result.schemaVersion !== 2 || result.spreadsheetId !== config.spreadsheetId || result.environment !== config.environment) throw new Error('SOURCE_MISMATCH');
      if (result.documentId !== id || !FILE_TYPES.has(result.mimeType) || typeof result.base64 !== 'string' || result.base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(result.base64)) throw new Error('INVALID_BACKEND_RESPONSE');
      const bytes = Buffer.from(result.base64, 'base64');
      if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error('BODY_TOO_LARGE');
      if (bytes.toString('base64') !== result.base64 || result.size !== bytes.length || !fileSignature(bytes, result.mimeType)) throw new Error('INVALID_BACKEND_RESPONSE');
      const name = String(result.name || 'document').replace(/[\r\n]/g, '').slice(0, 180);
      const disposition = new URL(request.url).searchParams.get('inline') === '1' && result.mimeType.startsWith('image/') ? 'inline' : 'attachment';
      return new Response(bytes, { status: 200, headers: { ...NO_STORE, 'Content-Type': result.mimeType, 'Content-Length': String(bytes.length), 'Content-Disposition': `${disposition}; filename="document"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Content-Security-Policy': "default-src 'none'; sandbox" } });
    } catch (error) { return errorResponse(error); }
  }
  return { state, mutate, file };
}

export const workspaceHandlers = createWorkspaceHandlers();
