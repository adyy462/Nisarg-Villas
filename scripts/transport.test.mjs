import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceTransport, createManagedFileObjectURL, validateManagedFileResponse, MAX_MANAGED_FILE_BYTES } from '../src/workspace-transport.js';
import { createPendingJournal, sendJournaledSave } from '../src/pending-journal.js';

const SHEET = 'EXAMPLE_INTERNAL_SHEET_IDENTIFIER';
const SOURCE = { spreadsheetId: SHEET, environment: 'test', sheetName: 'Plot Master', readOnly: false };
const TARGET = { spreadsheetId: SHEET, environment: 'test' };
const REVISION = '1'.repeat(64);
const NEXT_REVISION = '2'.repeat(64);
const DOCUMENT = 'example-document-1';
const PDF = Buffer.from('%PDF-1.7\nAnonymous test\n');
const REQUEST = { requestId: 'example-request-1', revision: REVISION, operation: 'enquiry.save', payload: { id: 'example-enquiry-1' } };
const state = (overrides = {}) => ({ ok: true, schemaVersion: 2, revision: REVISION, loadedAt: '2026-11-29T00:00:00.000Z', source: { ...SOURCE }, capabilities: { write: true, upload: true }, plots: [], enquiries: [], expenditures: [], ...overrides });
const ack = (overrides = {}) => ({ ok: true, schemaVersion: 2, spreadsheetId: SHEET, requestId: REQUEST.requestId, revision: NEXT_REVISION, state: state({ revision: NEXT_REVISION }), ...overrides });
const file = (overrides = {}) => ({ ok: true, schemaVersion: 2, spreadsheetId: SHEET, environment: 'test', documentId: DOCUMENT, name: 'Example.pdf', mimeType: 'application/pdf', size: PDF.length, base64: PDF.toString('base64'), ...overrides });

function googleFixture(responder) {
  const calls = [], network = [];
  const builder = (success, failure) => ({
    withSuccessHandler: callback => builder(callback, failure),
    withFailureHandler: callback => builder(success, callback),
    nisargInternalRequest(input) {
      calls.push({ input, success, failure });
      if (responder) queueMicrotask(() => success(responder(input)));
    }
  });
  return { calls, network, transport: createWorkspaceTransport({ internal: true, getBridge: () => builder(), fetcher: (...args) => { network.push(args); throw new Error('Unexpected HTTP fallback'); } }) };
}

test('internal mode without the Google bridge fails closed for every operation', async () => {
  let network = 0;
  const transport = createWorkspaceTransport({ internal: true, getBridge: () => undefined, fetcher: () => { network++; } });
  await assert.rejects(transport.readWorkspace(), { code: 'INTERNAL_BRIDGE_UNAVAILABLE' });
  await assert.rejects(transport.mutateWorkspace(REQUEST, SOURCE), { code: 'INTERNAL_BRIDGE_UNAVAILABLE' });
  await assert.rejects(transport.readManagedFile(DOCUMENT, SOURCE), { code: 'INTERNAL_BRIDGE_UNAVAILABLE' });
  assert.equal(network, 0);
});

test('initial internal read uses only the guarded RPC and accepts canonical state', async () => {
  const f = googleFixture(() => state());
  assert.deepEqual(await f.transport.readWorkspace(), state());
  assert.deepEqual(f.calls[0].input, { action: 'readState' });
  assert.equal(f.network.length, 0);
});

test('refresh binds the last accepted source and rejects a different environment', async () => {
  const f = googleFixture(() => state({ source: { ...SOURCE, environment: 'production' } }));
  await assert.rejects(f.transport.readWorkspace({ source: SOURCE }), { code: 'SOURCE_MISMATCH' });
  assert.deepEqual(f.calls[0].input, { action: 'readState', target: TARGET });
});

test('internal mutations preserve the exact original envelope and append only source target', async () => {
  const f = googleFixture(() => ack());
  const original = structuredClone(REQUEST);
  assert.deepEqual(await f.transport.mutateWorkspace(original, SOURCE), ack());
  assert.deepEqual(f.calls[0].input, { action: 'mutate', ...REQUEST, target: TARGET });
  assert.deepEqual(original, REQUEST);
  assert.equal(f.network.length, 0);
});

test('aborted RPC rejects as unknown and ignores a late successful acknowledgement', async () => {
  const f = googleFixture();
  const controller = new AbortController();
  const promise = f.transport.mutateWorkspace(REQUEST, SOURCE, { signal: controller.signal });
  assert.equal(f.calls.length, 1);
  controller.abort('timeout');
  await assert.rejects(promise, error => error.name === 'AbortError' && error.saveStatus === undefined);
  assert.doesNotThrow(() => f.calls[0].success(ack()));
  assert.doesNotThrow(() => f.calls[0].failure(new Error('late error')));
  assert.equal(f.network.length, 0);
});

test('already-aborted requests never dispatch a Google call', async () => {
  const f = googleFixture();
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.transport.readWorkspace({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal(f.calls.length, 0);
});

test('Google failure handlers cannot claim that a pending save was uncommitted', async () => {
  const f = googleFixture();
  const promise = f.transport.mutateWorkspace(REQUEST, SOURCE);
  f.calls[0].failure({ message: 'transport interrupted', saveStatus: 'not_committed', requestId: REQUEST.requestId });
  await assert.rejects(promise, error => error.code === 'INTERNAL_RPC_FAILURE' && error.saveStatus === undefined && error.requestId === undefined);
});

test('synchronous bridge exceptions also remain unknown despite misleading rejection fields', async () => {
  const bridge = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, nisargInternalRequest() { throw { code: 'REVISION_CONFLICT', saveStatus: 'not_committed', requestId: REQUEST.requestId }; } };
  const transport = createWorkspaceTransport({ internal: true, getBridge: () => bridge });
  await assert.rejects(transport.mutateWorkspace(REQUEST, SOURCE), error => error.code === 'INTERNAL_RPC_FAILURE' && error.saveStatus === undefined && error.requestId === undefined);
});

test('source-verified backend rejection preserves the exact definitive rejection', async () => {
  const f = googleFixture(() => ({ ok: false, schemaVersion: 2, spreadsheetId: SHEET, environment: 'test', code: 'REVISION_CONFLICT', error: 'The Sheet changed.', saveStatus: 'not_committed', requestId: REQUEST.requestId }));
  await assert.rejects(f.transport.mutateWorkspace(REQUEST, SOURCE), error => error.code === 'REVISION_CONFLICT' && error.saveStatus === 'not_committed' && error.requestId === REQUEST.requestId);
});

test('wrong request, workbook, environment or schema cannot authorize clearing recovery', async () => {
  for (const override of [{ requestId: 'different-request' }, { spreadsheetId: 'DIFFERENT_INTERNAL_SHEET_IDENTIFIER' }, { environment: 'production' }, { schemaVersion: 1 }]) {
    const f = googleFixture(() => ({ ok: false, schemaVersion: 2, spreadsheetId: SHEET, environment: 'test', code: 'REVISION_CONFLICT', error: 'The Sheet changed.', saveStatus: 'not_committed', requestId: REQUEST.requestId, ...override }));
    await assert.rejects(f.transport.mutateWorkspace(REQUEST, SOURCE), error => error.saveStatus === undefined && error.requestId === undefined);
  }
});

test('unknown Google transport outcome retains the actual pending journal', async () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const journal = createPendingJournal({ getStorage: () => storage, uuid: () => REQUEST.requestId });
  const original = journal.prepare(state(), REQUEST.operation, REQUEST.payload);
  const f = googleFixture();
  const promise = sendJournaledSave({ journal, request: original, source: SOURCE, checkState: value => value, send: request => f.transport.mutateWorkspace(request, SOURCE) });
  f.calls[0].failure(new Error('connection closed'));
  await assert.rejects(promise, { code: 'INTERNAL_RPC_FAILURE' });
  assert.deepEqual(journal.recoveryRequest(SOURCE), original);
});

test('success acknowledgements with wrong ID, source, schema or revision are rejected', async () => {
  for (const override of [{ requestId: 'different-request' }, { spreadsheetId: 'DIFFERENT_INTERNAL_SHEET_IDENTIFIER' }, { schemaVersion: 1 }, { revision: REVISION }, { state: state({ revision: NEXT_REVISION, source: { ...SOURCE, environment: 'production' } }) }]) {
    const f = googleFixture(() => ack(override));
    await assert.rejects(f.transport.mutateWorkspace(REQUEST, SOURCE), error => ['INVALID_BACKEND_RESPONSE', 'SOURCE_MISMATCH'].includes(error.code) && error.saveStatus === undefined);
  }
});

test('invalid source fails before dispatching mutations or file reads', async () => {
  const f = googleFixture();
  await assert.rejects(f.transport.mutateWorkspace(REQUEST, null), { code: 'SOURCE_MISMATCH' });
  await assert.rejects(f.transport.readManagedFile(DOCUMENT, {}), { code: 'SOURCE_MISMATCH' });
  assert.equal(f.calls.length, 0);
});

test('managed file RPC is source-bound and produces a validated private Blob', async () => {
  const f = googleFixture(() => file());
  const value = await f.transport.readManagedFile(DOCUMENT, SOURCE);
  assert.deepEqual(f.calls[0].input, { action: 'readFile', documentId: DOCUMENT, target: TARGET });
  assert.equal(value.mimeType, 'application/pdf');
  assert.equal(value.blob.type, 'application/pdf');
  assert.deepEqual(Buffer.from(await value.blob.arrayBuffer()), PDF);
  assert.equal(f.network.length, 0);
});

test('file responses reject wrong sources, IDs, sizes, MIME, signatures and base64', () => {
  for (const override of [
    { spreadsheetId: 'DIFFERENT_INTERNAL_SHEET_IDENTIFIER' }, { environment: 'production' }, { documentId: 'another-document' }, { schemaVersion: 1 },
    { size: 0 }, { size: PDF.length + 1 }, { size: MAX_MANAGED_FILE_BYTES + 1 }, { mimeType: 'text/html' }, { mimeType: 'image/png' },
    { base64: '<script>' }, { base64: PDF.toString('base64') + '\n' }, { base64: Buffer.from('HTML').toString('base64'), size: 4 },
    { base64: 'TR==', size: 1 }, { base64: 'A'.repeat(Math.ceil(MAX_MANAGED_FILE_BYTES / 3) * 4 + 4) }
  ]) assert.throws(() => validateManagedFileResponse(file(override), DOCUMENT, SOURCE), error => ['SOURCE_MISMATCH', 'INVALID_FILE_RESPONSE'].includes(error.code));
});

test('file validation permits the supported image signatures and sanitizes filenames', () => {
  const samples = [
    ['image/png', Buffer.from([137,80,78,71,13,10,26,10])],
    ['image/jpeg', Buffer.from([255,216,255,0])],
    ['image/webp', Buffer.from('RIFF0000WEBP')]
  ];
  for (const [mimeType, bytes] of samples) {
    const value = validateManagedFileResponse(file({ mimeType, size: bytes.length, base64: bytes.toString('base64'), name: '../bad\r\nname' }), DOCUMENT, SOURCE);
    assert.equal(value.mimeType, mimeType);
    assert.equal(value.name.includes('/'), false);
    assert.equal(/[\r\n]/.test(value.name), false);
  }
});

test('a maximum-size supported attachment validates without truncation', () => {
  const bytes = Buffer.alloc(MAX_MANAGED_FILE_BYTES, 32);
  bytes.write('%PDF-1.7');
  const value = validateManagedFileResponse(file({ size: bytes.length, base64: bytes.toString('base64') }), DOCUMENT, SOURCE);
  assert.equal(value.size, MAX_MANAGED_FILE_BYTES);
  assert.deepEqual(Buffer.from(value.bytes), bytes);
});

test('object URLs expose explicit idempotent cleanup', () => {
  const revoked = [];
  const value = validateManagedFileResponse(file(), DOCUMENT, SOURCE);
  const ready = createManagedFileObjectURL(value, { createObjectURL: blob => { assert.equal(blob.type, 'application/pdf'); return 'blob:private-test'; }, revokeObjectURL: url => revoked.push(url) });
  assert.equal(ready.url, 'blob:private-test');
  ready.revoke(); ready.revoke();
  assert.deepEqual(revoked, ['blob:private-test']);
});

test('external build retains same-origin HTTP reads and exact original mutation bodies', async () => {
  const calls = [];
  const transport = createWorkspaceTransport({ internal: false, getBridge: () => { throw new Error('Unexpected bridge'); }, fetcher: async (url, options) => { calls.push({ url, options }); return Response.json(url === '/api/state' ? state() : ack()); } });
  await transport.readWorkspace();
  await transport.mutateWorkspace(REQUEST, SOURCE);
  assert.equal(calls[0].url, '/api/state');
  assert.equal(calls[0].options.credentials, 'same-origin');
  assert.equal(calls[1].url, '/api/mutate');
  assert.deepEqual(JSON.parse(calls[1].options.body), REQUEST);
  assert.equal(calls[1].options.credentials, 'same-origin');
});

test('external HTTP adapter retains the already verified server rejection contract', async () => {
  const transport = createWorkspaceTransport({ internal: false, fetcher: async () => Response.json({ ok: false, code: 'REVISION_CONFLICT', error: 'Changed', saveStatus: 'not_committed', requestId: REQUEST.requestId }, { status: 409 }) });
  await assert.rejects(transport.mutateWorkspace(REQUEST, SOURCE), error => error.saveStatus === 'not_committed' && error.requestId === REQUEST.requestId);
});
