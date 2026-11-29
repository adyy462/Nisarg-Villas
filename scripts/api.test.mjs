import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createWorkspaceHandlers, signEnvelope } from '../server/workspace.js';

// Synthetic identifiers, credentials, dates and records only. No live endpoint
// or business snapshot belongs in this test suite.
const ENDPOINT = 'https://script.google.com/macros/s/EXAMPLE_DEPLOYMENT/exec';
const SHEET_ID = 'EXAMPLE_SPREADSHEET_IDENTIFIER_FOR_TESTS';
const SECRET = 'ab'.repeat(32);
const NOW = 1735689600000;
const INITIAL_REVISION = 'revision-test-0001';
const UPDATED_REVISION = 'revision-test-0002';
const REQUEST_ID = 'request-test-0001';
const GENERATED_ID = 'generated-read-request-0001';
const DOCUMENT_ID = 'document-test-0001';
const LOCAL_ORIGIN = 'http://localhost:5173';
const PREVIEW_ORIGIN = 'https://example-preview.vercel.app';
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const PDF_BYTES = Buffer.from('%PDF-1.7\n%Anonymous fixture\n', 'utf8');
const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

const LOCAL_ENV = {
  NODE_ENV: 'development',
  NISARG_ALLOW_LOCAL_READS: 'true',
  NISARG_ENVIRONMENT: 'test',
  PLOTS_APPS_SCRIPT_URL: ENDPOINT,
  PLOTS_SPREADSHEET_ID: SHEET_ID,
  PLOTS_API_SECRET: SECRET,
};
const PREVIEW_ENV = {
  ...LOCAL_ENV,
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  VERCEL_URL: 'example-preview.vercel.app',
  NISARG_API_ACCESS_MODE: 'vercel-protected',
};

function canonicalState(overrides = {}) {
  return {
    ok: true,
    schemaVersion: 2,
    revision: INITIAL_REVISION,
    loadedAt: new Date(NOW).toISOString(),
    source: { spreadsheetId: SHEET_ID, sheetName: 'Plot Master', environment: 'test', readOnly: false },
    capabilities: { write: true, upload: true },
    plots: [{ id: 'P1', plotNo: 1, client: { name: 'Example buyer', city: '' }, financials: { finalValue: 100, aggregateReceivedCheque: 20, aggregateReceivedCash: 5, openingReceivedCheque: 20, openingReceivedCash: 5, paymentHistory: [] } }],
    enquiries: [],
    expenditures: [],
    warnings: [],
    ...overrides,
  };
}

function mutation(overrides = {}) {
  return {
    requestId: REQUEST_ID,
    revision: INITIAL_REVISION,
    operation: 'enquiry.save',
    payload: { id: 'enquiry-test-0001', date: '2025-01-01', name: 'Example enquiry', phone: '', interestedPlot: '', requirements: '', status: 'New', followUpDate: '', notes: '' },
    ...overrides,
  };
}

function acknowledgement(overrides = {}) {
  return { ok: true, requestId: REQUEST_ID, revision: UPDATED_REVISION, state: canonicalState({ revision: UPDATED_REVISION }), ...overrides };
}

function fileResult(overrides = {}) {
  return { ok: true, schemaVersion: 2, spreadsheetId: SHEET_ID, environment: 'test', documentId: DOCUMENT_ID, name: 'Example document.pdf', mimeType: 'application/pdf', size: PDF_BYTES.length, base64: PDF_BYTES.toString('base64'), ...overrides };
}

function mutationRequest(input = mutation(), { url = `${LOCAL_ORIGIN}/api/mutate`, headers = {}, raw } = {}) {
  const requestHeaders = new Headers({ Origin: new URL(url).origin, 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' });
  for (const [name, value] of Object.entries(headers)) {
    if (value === null) requestHeaders.delete(name);
    else requestHeaders.set(name, value);
  }
  return new Request(url, { method: 'POST', headers: requestHeaders, body: raw === undefined ? JSON.stringify(input) : raw });
}

function fixture(result = canonicalState(), env = LOCAL_ENV) {
  const calls = [];
  const handlers = createWorkspaceHandlers({
    env,
    now: () => NOW,
    uuid: () => GENERATED_ID,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      return typeof result === 'function' ? result(url, options) : Response.json(result);
    },
  });
  return { handlers, calls };
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control') || '', /private.*no-store/);
  const body = await response.json();
  assert.equal(body.ok, false);
  if (code) assert.equal(body.code, code);
  return body;
}

function inspectSignedCall(call) {
  assert.equal(call.url, ENDPOINT);
  assert.equal(call.options.method, 'POST');
  assert.equal(call.options.headers['Content-Type'], 'application/json');
  assert.equal(call.options.headers.Accept, 'application/json');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.redirect, 'follow');
  assert.ok(call.options.signal instanceof AbortSignal);
  const envelope = JSON.parse(call.options.body);
  assert.deepEqual(Object.keys(envelope).sort(), ['protocol', 'requestId', 'issuedAt', 'payload', 'signature'].sort());
  assert.equal(envelope.protocol, 2);
  assert.equal(envelope.issuedAt, NOW);
  const expected = createHmac('sha256', SECRET).update(`2.${envelope.requestId}.${NOW}.${envelope.payload}`).digest('base64url');
  assert.equal(envelope.signature, expected);
  assert.doesNotMatch(envelope.payload, /[+/=]/);
  return { envelope, payload: JSON.parse(Buffer.from(envelope.payload, 'base64url').toString('utf8')) };
}

test('unconfigured access fails closed before any Google request', async () => {
  const { handlers, calls } = fixture(canonicalState(), {});
  await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 503, 'ACCESS_NOT_CONFIGURED');
  await expectError(await handlers.mutate(mutationRequest()), 503, 'ACCESS_NOT_CONFIGURED');
  await expectError(await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}`)), 503, 'ACCESS_NOT_CONFIGURED');
  assert.equal(calls.length, 0);
});

test('unsupported HTTP methods are rejected before reaching the backend', async () => {
  const { handlers, calls } = fixture();
  for (const [method, route] of [['POST', 'state'], ['PUT', 'state'], ['GET', 'mutate'], ['DELETE', 'mutate'], ['POST', 'file']]) {
    await expectError(await handlers[route](new Request(`${LOCAL_ORIGIN}/api/${route}`, { method })), 405, 'METHOD_NOT_ALLOWED');
  }
  assert.equal(calls.length, 0);
});

test('missing or invalid spreadsheet/secret configuration never reaches Google', async () => {
  for (const [key, value] of [
    ['PLOTS_SPREADSHEET_ID', undefined], ['PLOTS_SPREADSHEET_ID', '../invalid'],
    ['PLOTS_API_SECRET', undefined], ['PLOTS_API_SECRET', 'short'], ['PLOTS_API_SECRET', 'zz'.repeat(32)],
    ['PLOTS_APPS_SCRIPT_URL', undefined],
  ]) {
    const { handlers, calls } = fixture(canonicalState(), { ...LOCAL_ENV, [key]: value });
    await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 503, 'CONNECTION_NOT_CONFIGURED');
    assert.equal(calls.length, 0, `${key} must fail before fetch`);
  }
});

test('only the exact HTTPS Apps Script exec endpoint form is permitted', async () => {
  for (const endpoint of [
    'https://example.com/macros/s/EXAMPLE_DEPLOYMENT/exec',
    'http://script.google.com/macros/s/EXAMPLE_DEPLOYMENT/exec',
    'https://script.google.com:8443/macros/s/EXAMPLE_DEPLOYMENT/exec',
    'https://name:password@script.google.com/macros/s/EXAMPLE_DEPLOYMENT/exec',
    `${ENDPOINT}?query=value`, `${ENDPOINT}#fragment`, ENDPOINT.replace('/exec', '/dev'),
  ]) {
    const { handlers, calls } = fixture(canonicalState(), { ...LOCAL_ENV, PLOTS_APPS_SCRIPT_URL: endpoint });
    await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 503, 'CONNECTION_NOT_CONFIGURED');
    assert.equal(calls.length, 0, endpoint);
  }
});

test('preview and production deployments cannot use each other’s backend environment', async () => {
  for (const environment of [
    { ...PREVIEW_ENV, NISARG_ENVIRONMENT: 'production' },
    { ...PREVIEW_ENV, VERCEL_ENV: 'production', NISARG_ENVIRONMENT: 'test' },
  ]) {
    const { handlers, calls } = fixture(canonicalState(), environment);
    await expectError(await handlers.state(new Request(`${PREVIEW_ORIGIN}/api/state`)), 503, 'ENVIRONMENT_MISMATCH');
    assert.equal(calls.length, 0);
  }
  const productionState = canonicalState({ source: { ...canonicalState().source, environment: 'production' } });
  const { handlers, calls } = fixture(productionState, { ...PREVIEW_ENV, VERCEL_ENV: 'production', NISARG_ENVIRONMENT: 'production' });
  assert.equal((await handlers.state(new Request(`${PREVIEW_ORIGIN}/api/state`))).status, 200);
  assert.equal(calls.length, 1);
});

test('custom domains, local production and unprotected deployment configuration fail closed', async () => {
  const cases = [
    [PREVIEW_ENV, 'https://example.com/api/state'],
    [{ ...PREVIEW_ENV, NISARG_API_ACCESS_MODE: undefined }, `${PREVIEW_ORIGIN}/api/state`],
    [{ ...LOCAL_ENV, NODE_ENV: 'production' }, `${LOCAL_ORIGIN}/api/state`],
    [{ ...LOCAL_ENV, NISARG_ENVIRONMENT: 'production' }, `${LOCAL_ORIGIN}/api/state`],
    [LOCAL_ENV, 'http://untrusted.example/api/state'],
  ];
  for (const [env, url] of cases) {
    const { handlers, calls } = fixture(canonicalState(), env);
    await expectError(await handlers.state(new Request(url)), 503, 'ACCESS_NOT_CONFIGURED');
    assert.equal(calls.length, 0);
  }
});

test('HMAC envelope matches an independent UTF-8 protocol vector and uses the secret as a string key', () => {
  // Expected vector computed independently with Python hmac/hashlib.
  const payload = { action: 'mutate', revision: INITIAL_REVISION, operation: 'enquiry.save', payload: { id: 'enquiry-test-0001', name: 'नमुना' }, actor: { type: 'vercel-deployment', deployment: 'example-preview.vercel.app' } };
  assert.deepEqual(signEnvelope(payload, REQUEST_ID, SECRET, NOW), {
    protocol: 2, requestId: REQUEST_ID, issuedAt: NOW,
    payload: 'eyJhY3Rpb24iOiJtdXRhdGUiLCJyZXZpc2lvbiI6InJldmlzaW9uLXRlc3QtMDAwMSIsIm9wZXJhdGlvbiI6ImVucXVpcnkuc2F2ZSIsInBheWxvYWQiOnsiaWQiOiJlbnF1aXJ5LXRlc3QtMDAwMSIsIm5hbWUiOiLgpKjgpK7gpYHgpKjgpL4ifSwiYWN0b3IiOnsidHlwZSI6InZlcmNlbC1kZXBsb3ltZW50IiwiZGVwbG95bWVudCI6ImV4YW1wbGUtcHJldmlldy52ZXJjZWwuYXBwIn19',
    signature: 'YbJU-wK8aeAIxHVNxiik4ADrwDudKoIKvugX3kHjlp0',
  });
});

test('business reads use signed POST requests with a server-controlled deployment actor and destination', async () => {
  const expectedState = canonicalState();
  const { handlers, calls } = fixture({ ok: true, state: expectedState }, PREVIEW_ENV);
  const response = await handlers.state(new Request(`${PREVIEW_ORIGIN}/api/state`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('cache-control'), /private.*no-store/);
  assert.deepEqual(await response.json(), expectedState);
  const { envelope, payload } = inspectSignedCall(calls[0]);
  assert.equal(envelope.requestId, GENERATED_ID);
  assert.deepEqual(payload, { action: 'readState', target: { spreadsheetId: SHEET_ID, environment: 'test' }, actor: { type: 'vercel-deployment', deployment: PREVIEW_ENV.VERCEL_URL } });
});

test('signed destinations come from production server configuration despite browser hints', async () => {
  const productionWorkbook = 'ANOTHER_SYNTHETIC_WORKBOOK_IDENTIFIER';
  const target = { spreadsheetId: productionWorkbook, environment: 'production' };
  const productionState = canonicalState({ source: { ...canonicalState().source, ...target } });
  const { handlers, calls } = fixture(productionState, { ...PREVIEW_ENV, VERCEL_ENV: 'production', NISARG_ENVIRONMENT: 'production', PLOTS_SPREADSHEET_ID: productionWorkbook });
  const response = await handlers.state(new Request(`${PREVIEW_ORIGIN}/api/state?spreadsheetId=untrusted&environment=test`, {
    headers: { 'X-Spreadsheet-Id': 'untrusted', 'X-Environment': 'test' },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(inspectSignedCall(calls[0]).payload.target, target);
});

test('state reads reject a different workbook, environment or source tab', async () => {
  for (const source of [
    { ...canonicalState().source, spreadsheetId: 'ANOTHER_SYNTHETIC_WORKBOOK_IDENTIFIER' },
    { ...canonicalState().source, environment: 'production' },
    { ...canonicalState().source, sheetName: 'Unexpected tab' },
  ]) {
    const { handlers } = fixture(canonicalState({ source }));
    await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 502, 'SOURCE_MISMATCH');
  }
});

test('malformed canonical state is not accepted as a successful read', async () => {
  for (const state of [
    canonicalState({ schemaVersion: 1 }), canonicalState({ revision: '' }), canonicalState({ loadedAt: 'invalid date' }),
    canonicalState({ enquiries: null }), canonicalState({ expenditures: {} }),
    canonicalState({ plots: [{ id: 'P1', plotNo: 1 }] }), canonicalState({ capabilities: { write: 'yes' } }),
    canonicalState({ source: { ...canonicalState().source, readOnly: true } }),
  ]) {
    const { handlers } = fixture(state);
    await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 502, 'INVALID_BACKEND_RESPONSE');
  }
});

test('missing/cross-origin mutation headers are rejected before contacting Google', async () => {
  const { handlers, calls } = fixture(acknowledgement());
  for (const headers of [
    { Origin: null }, { Origin: 'null' }, { Origin: 'https://attacker.example' },
    { Origin: 'http://localhost:9999' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' },
  ]) await expectError(await handlers.mutate(mutationRequest(mutation(), { headers })), 403, 'ORIGIN_NOT_ALLOWED');
  assert.equal(calls.length, 0);
});

test('non-JSON save requests are rejected before contacting Google', async () => {
  const { handlers, calls } = fixture(acknowledgement());
  for (const contentType of [null, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
    await expectError(await handlers.mutate(mutationRequest(mutation(), { headers: { 'Content-Type': contentType } })), 415, 'INVALID_REQUEST');
  }
  assert.equal(calls.length, 0);
});

test('malformed or unsupported mutation envelopes are rejected before contacting Google', async () => {
  const { handlers, calls } = fixture(acknowledgement());
  for (const input of [null, [], mutation({ requestId: 'x' }), mutation({ revision: '' }), mutation({ operation: 'sheet.clear' }), mutation({ payload: [] }), mutation({ payload: null }), mutation({ actor: { user: 'untrusted browser actor' } }), mutation({ target: { spreadsheetId: 'UNTRUSTED_BROWSER_WORKBOOK', environment: 'production' } })]) {
    await expectError(await handlers.mutate(mutationRequest(input)), 400, 'INVALID_REQUEST');
  }
  await expectError(await handlers.mutate(mutationRequest(undefined, { raw: '{invalid' })), 400, 'INVALID_REQUEST');
  assert.equal(calls.length, 0);
});

test('oversized incoming mutations are rejected before forwarding them', async () => {
  const { handlers, calls } = fixture(acknowledgement());
  await expectError(await handlers.mutate(mutationRequest(undefined, { raw: 'x'.repeat(3_100_001) })), 413, 'BODY_TOO_LARGE');
  assert.equal(calls.length, 0);
});

test('a mutation is signed with the exact submitted request ID and revision before accepting its acknowledgement', async () => {
  const input = mutation();
  const expected = acknowledgement();
  const { handlers, calls } = fixture(expected);
  const response = await handlers.mutate(mutationRequest(input, { headers: { 'Content-Type': 'APPLICATION/JSON; charset=UTF-8' } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...expected, replayed: false });
  const { envelope, payload } = inspectSignedCall(calls[0]);
  assert.equal(envelope.requestId, input.requestId);
  assert.deepEqual(payload, { action: 'mutate', revision: input.revision, operation: input.operation, payload: input.payload, target: { spreadsheetId: SHEET_ID, environment: 'test' }, actor: { type: 'vercel-deployment', deployment: 'local-test' } });
});

test('mutation success requires the exact request ID and matching canonical revision', async () => {
  for (const result of [
    acknowledgement({ requestId: 'other-request-0001' }), acknowledgement({ requestId: undefined }),
    acknowledgement({ revision: 'other-revision-0001' }), acknowledgement({ state: undefined }),
  ]) {
    const { handlers } = fixture(result);
    await expectError(await handlers.mutate(mutationRequest()), 502, 'INVALID_BACKEND_RESPONSE');
  }
  const { handlers } = fixture(acknowledgement({ state: canonicalState({ revision: UPDATED_REVISION, source: { ...canonicalState().source, spreadsheetId: 'ANOTHER_SYNTHETIC_WORKBOOK_IDENTIFIER' } }) }));
  await expectError(await handlers.mutate(mutationRequest()), 502, 'SOURCE_MISMATCH');
});

test('a verified replay acknowledgement is returned without fabricating another save', async () => {
  const { handlers, calls } = fixture(acknowledgement({ replayed: true }));
  const response = await handlers.mutate(mutationRequest());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).replayed, true);
  assert.equal(calls.length, 1);
});

test('backend conflicts retain their conflict code and readable explanation', async () => {
  for (const code of ['REVISION_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'RECONCILIATION_REQUIRED']) {
    const { handlers } = fixture({ ok: false, code, error: 'The saved records changed. Review the latest state.' });
    const body = await expectError(await handlers.mutate(mutationRequest()), 409, code);
    assert.equal(body.error, 'The saved records changed. Review the latest state.');
  }
});

test('backend authorization, busy, validation and read-only failures are not successes', async () => {
  for (const [code, status] of [['AUTH_FAILED', 502], ['BUSY', 503], ['VALIDATION_ERROR', 400], ['READ_ONLY', 503], ['NOT_INITIALIZED', 503], ['TARGET_MISMATCH', 503]]) {
    const { handlers } = fixture({ ok: false, code, error: 'Example backend rejection.' });
    await expectError(await handlers.mutate(mutationRequest()), status, code);
  }
});

test('a save is marked uncommitted only when the backend explicitly proves that outcome', async () => {
  for (const saveStatus of ['not_committed', 'unknown', undefined, false]) {
    const { handlers } = fixture({ ok: false, code: 'INVALID_REQUEST', error: 'Example validation failure.', saveStatus, requestId: REQUEST_ID, schemaVersion: 2, spreadsheetId: SHEET_ID, environment: 'test' });
    const body = await expectError(await handlers.mutate(mutationRequest()), 400, 'INVALID_REQUEST');
    if (saveStatus === 'not_committed') assert.equal(body.saveStatus, 'not_committed');
    else assert.equal(Object.hasOwn(body, 'saveStatus'), false);
  }
  for (const mismatched of [{ requestId: 'other-request' }, { spreadsheetId: 'ANOTHER_EXAMPLE_WORKBOOK' }, { environment: 'production' }, { schemaVersion: 1 }]) {
    const { handlers } = fixture({ ok: false, code: 'INVALID_REQUEST', error: 'Example validation failure.', saveStatus: 'not_committed', requestId: REQUEST_ID, schemaVersion: 2, spreadsheetId: SHEET_ID, environment: 'test', ...mismatched });
    const body = await expectError(await handlers.mutate(mutationRequest()), 400, 'INVALID_REQUEST');
    assert.equal(Object.hasOwn(body, 'saveStatus'), false);
  }
});

test('a backend timeout reports an unknown save outcome instead of claiming that nothing changed', async () => {
  for (const name of ['TimeoutError', 'AbortError']) {
    const { handlers, calls } = fixture(() => { throw new DOMException('Synthetic timeout', name); });
    const body = await expectError(await handlers.mutate(mutationRequest()), 504, 'TIMEOUT');
    assert.match(body.error, /may already have completed/i);
    assert.match(body.error, /retry the same submission/i);
    assert.equal(inspectSignedCall(calls[0]).envelope.requestId, REQUEST_ID);
  }
});

test('sign-in HTML, non-success HTTP responses and invalid JSON never become workspace data', async () => {
  for (const [factory, code] of [
    [() => new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html' } }), 'BACKEND_AUTH_REQUIRED'],
    [() => new Response('Service unavailable', { status: 503 }), 'BACKEND_UNAVAILABLE'],
    [() => new Response('{invalid', { headers: { 'Content-Type': 'application/json' } }), 'INVALID_BACKEND_RESPONSE'],
    [() => Response.json({ state: canonicalState() }), 'INVALID_BACKEND_RESPONSE'],
  ]) {
    const { handlers } = fixture(factory);
    await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 502, code);
  }
});

test('oversized upstream responses are rejected with no partial state accepted', async () => {
  const { handlers } = fixture(() => new Response(' '.repeat(10_000_001), { headers: { 'Content-Type': 'application/json' } }));
  await expectError(await handlers.state(new Request(`${LOCAL_ORIGIN}/api/state`)), 413, 'BODY_TOO_LARGE');
});

test('document downloads require an association ID and never accept a raw Drive file ID route', async () => {
  const { handlers, calls } = fixture(fileResult());
  for (const query of ['', '?fileId=raw-drive-file-example', '?documentId=bad.id', '?documentId=../other', `?documentId=${'a'.repeat(129)}`]) {
    await expectError(await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file${query}`)), 400, 'INVALID_REQUEST');
  }
  assert.equal(calls.length, 0);
  const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}&fileId=ignored-raw-id`));
  assert.equal(response.status, 200);
  assert.deepEqual(inspectSignedCall(calls[0]).payload, { action: 'readFile', documentId: DOCUMENT_ID, target: { spreadsheetId: SHEET_ID, environment: 'test' }, actor: { type: 'vercel-deployment', deployment: 'local-test' } });
});

test('valid managed files return only verified bytes with private download headers', async () => {
  const { handlers } = fixture(fileResult({ name: 'Example\r\ndocument.pdf' }));
  const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}&inline=1`));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF_BYTES);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-length'), String(PDF_BYTES.length));
  assert.match(response.headers.get('cache-control'), /private.*no-store/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy'), /sandbox/);
  assert.match(response.headers.get('content-disposition'), /^attachment;/);
  assert.doesNotMatch(response.headers.get('content-disposition'), /[\r\n]/);
});

test('every document ID length accepted by the backend remains downloadable', async () => {
  for (const documentId of ['d', 'doc-1', 'd'.repeat(128)]) {
    const { handlers } = fixture(fileResult({ documentId }));
    const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${documentId}`));
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF_BYTES);
  }
});

test('only image documents support inline previews', async () => {
  const { handlers } = fixture(fileResult({ name: 'Example image.png', mimeType: 'image/png', base64: PNG_BYTES.toString('base64'), size: PNG_BYTES.length }));
  const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}&inline=1`));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /^inline;/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG_BYTES);
});

test('file replies from another workbook or environment are rejected', async () => {
  for (const overrides of [
    { spreadsheetId: 'ANOTHER_SYNTHETIC_WORKBOOK_IDENTIFIER' }, { environment: 'production' },
    { spreadsheetId: undefined }, { environment: undefined },
  ]) {
    const { handlers } = fixture(fileResult(overrides));
    await expectError(await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}`)), 502, 'SOURCE_MISMATCH');
  }
});

test('managed document identity, schema, MIME, canonical base64, size and file signature must match', async () => {
  for (const overrides of [
    { documentId: 'other-document-0001' }, { schemaVersion: 1 },
    { mimeType: 'text/html' }, { mimeType: 'image/svg+xml' }, { mimeType: 'image/png' },
    { size: PDF_BYTES.length + 1 }, { size: undefined },
    { base64: `${PDF_BYTES.toString('base64')}=` }, { base64: 'JVBERi0=\n' },
    { base64: 'JVBERi0', size: 5 },
    { base64: Buffer.from('<html>not a PDF</html>').toString('base64'), size: 22 },
  ]) {
    const { handlers } = fixture(fileResult(overrides));
    const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}`));
    assert.equal(response.status, 502, JSON.stringify(overrides));
    assert.equal((await response.json()).ok, false);
  }
});

test('files exceeding 2 MiB are refused even when their MIME signature is valid', async () => {
  const bytes = Buffer.alloc(MAX_FILE_BYTES + 1, 0);
  PDF_BYTES.copy(bytes);
  const { handlers } = fixture(fileResult({ base64: bytes.toString('base64'), size: bytes.length }));
  const response = await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}`));
  assert.ok(response.status >= 400);
  assert.equal((await response.json()).ok, false);
});

test('unmanaged or missing document associations remain backend rejections', async () => {
  for (const code of ['FILE_NOT_MANAGED', 'NOT_FOUND']) {
    const { handlers } = fixture({ ok: false, code, error: 'The document association is unavailable.' });
    await expectError(await handlers.file(new Request(`${LOCAL_ORIGIN}/api/file?documentId=${DOCUMENT_ID}`)), 400, code);
  }
});
