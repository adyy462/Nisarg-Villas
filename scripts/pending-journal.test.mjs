import assert from 'node:assert/strict';
import test from 'node:test';
import { createPendingJournal, PENDING_SAVE_STORAGE_KEY, recoverJournaledSave, sendJournaledSave } from '../src/pending-journal.js';

const source = { spreadsheetId: 'anonymous_workbook_fixture_001', environment: 'test' };
const revision = 'a'.repeat(64);
const nextRevision = 'b'.repeat(64);
const initial = { source, revision, capabilities: { write: true } };
const draft = () => ({ id: 'anonymous_record_001', date: '2026-01-01', name: 'Example', phone: '', interestedPlot: '', requirements: '', status: 'New', followUpDate: '', notes: '' });
const checkState = value => { assert.equal(value.ok, true); return value; };

function memoryStorage() {
  const entries = new Map();
  return {
    entries,
    getItem(key) { return entries.has(key) ? entries.get(key) : null; },
    setItem(key, value) { entries.set(key, String(value)); },
    removeItem(key) { entries.delete(key); },
  };
}
function journalFor(storage, suffix = '001') {
  return createPendingJournal({ getStorage: () => storage, uuid: () => `anonymous_request_${suffix}`, now: () => '2026-01-01T00:00:00.000Z' });
}
function staged(storage = memoryStorage()) {
  const journal = journalFor(storage);
  const request = journal.prepare(initial, 'enquiry.save', draft());
  return { storage, journal, request };
}
function acknowledgement(request, overrides = {}) {
  const state = { ok: true, source, revision: nextRevision };
  return { ok: true, requestId: request.requestId, revision: state.revision, state, ...overrides };
}
function send(journal, request, response) {
  return sendJournaledSave({ journal, request, source, checkState, send: async () => typeof response === 'function' ? response() : response });
}
const stored = storage => storage.getItem(PENDING_SAVE_STORAGE_KEY);

test('persists the original envelope before sending and restores it after reload', () => {
  const storage = memoryStorage();
  const journal = journalFor(storage);
  const payload = draft();
  const request = journal.prepare(initial, 'enquiry.save', payload);
  assert.deepEqual(JSON.parse(stored(storage)).request, request);
  payload.notes = 'Changed after submission';
  const restored = journalFor(storage, 'different');
  assert.deepEqual(restored.recoveryRequest(source), request);
  assert.equal(restored.recoveryRequest(source).payload.notes, '');
  assert.deepEqual(Object.keys(JSON.parse(stored(storage))).sort(), ['createdAt', 'request', 'source', 'version']);
  assert.deepEqual(restored.status(source).pendingSave, {
    requestId: request.requestId, operation: 'enquiry.save', createdAt: '2026-01-01T00:00:00.000Z', acknowledged: false, sourceMatches: true, notCommitted: false,
  });
});

test('blocks changed and unrelated drafts while reusing an exact retry despite property order or newer revision', () => {
  const { journal, request } = staged();
  assert.throws(() => journal.prepare(initial, 'enquiry.save', { ...draft(), notes: 'Changed' }), /Recover that save/);
  assert.throws(() => journal.prepare(initial, 'enquiry.archive', { id: draft().id, archived: true, reason: 'Example' }), /Recover that save/);
  const reordered = Object.fromEntries(Object.entries(draft()).reverse());
  assert.deepEqual(journal.prepare({ ...initial, revision: nextRevision }, 'enquiry.save', reordered), request);
});

test('a fresh source read precedes explicit recovery and the original request is replayed unchanged', async () => {
  const { storage, request } = staged();
  const reloaded = journalFor(storage, 'new');
  const events = [];
  const result = await recoverJournaledSave({
    journal: reloaded,
    readState: async () => { events.push('read'); return { ...initial, revision: nextRevision, capabilities: { write: false } }; },
    send: async (original, verifiedSource) => {
      events.push('send');
      assert.deepEqual(original, request);
      assert.deepEqual(verifiedSource, source);
      return send(reloaded, original, acknowledgement(original));
    },
  });
  assert.deepEqual(events, ['read', 'send']);
  assert.equal(result.revision, nextRevision);
  assert.equal(stored(storage), null);
});

test('recovery refuses a different workbook or environment before dispatching', async () => {
  for (const changedSource of [{ ...source, spreadsheetId: 'another_anonymous_workbook_002' }, { ...source, environment: 'production' }]) {
    const { storage, journal, request } = staged();
    let calls = 0;
    await assert.rejects(recoverJournaledSave({ journal, readState: async () => ({ ...initial, source: changedSource }), send: async () => { calls++; } }), /different workbook or environment/);
    assert.equal(calls, 0);
    assert.equal(journal.status(changedSource).pendingSave.sourceMatches, false);
    assert.deepEqual(JSON.parse(stored(storage)).request, request);
    assert.throws(() => journal.prepare({ ...initial, source: changedSource }, 'enquiry.save', draft()), /different workbook or environment/);
  }
});

test('failed or superseded verification reads keep the pending request without a POST', async () => {
  const { storage, journal } = staged();
  let calls = 0;
  await assert.rejects(recoverJournaledSave({ journal, readState: async () => null, send: async () => { calls++; } }), /could not be verified/);
  assert.equal(calls, 0);
  assert.notEqual(stored(storage), null);
});

test('network errors, timeouts, and ambiguous backend errors survive reload', async () => {
  const failures = [new TypeError('Network failed'), Object.assign(new Error('Timed out'), { code: 'TIMEOUT' }), Object.assign(new Error('A stored row is invalid'), { code: 'INVALID_REQUEST', saveStatus: 'unknown' }), Object.assign(new Error('Conflict without receipt proof'), { code: 'REVISION_CONFLICT' })];
  for (const failure of failures) {
    const { storage, journal, request } = staged();
    await assert.rejects(send(journal, request, () => { throw failure; }), error => error === failure);
    assert.deepEqual(journalFor(storage, 'new').recoveryRequest(source), request);
  }
});

test('only a matching definitive rejection clears the pending request and permits a corrected draft', async () => {
  const { storage, journal, request } = staged();
  const failure = Object.assign(new Error('Invalid input'), { code: 'INVALID_REQUEST', requestId: request.requestId, saveStatus: 'not_committed' });
  await assert.rejects(send(journal, request, () => { throw failure; }), error => error === failure);
  assert.equal(stored(storage), null);
  const corrected = journalFor(storage, '002').prepare(initial, 'enquiry.save', { ...draft(), name: 'Corrected example' });
  assert.notEqual(corrected.requestId, request.requestId);
  assert.equal(corrected.payload.name, 'Corrected example');
});

test('a rejection with no matching request ID cannot discard a pending financial request', async () => {
  for (const id of [undefined, 'another_request_002']) {
    const { storage, journal, request } = staged();
    const failure = Object.assign(new Error('Invalid input'), { code: 'INVALID_REQUEST', requestId: id, saveStatus: 'not_committed' });
    await assert.rejects(send(journal, request, () => { throw failure; }), /Invalid input/);
    assert.deepEqual(JSON.parse(stored(storage)).request, request);
  }
});

test('wrong request IDs, revisions, or source in an acknowledgement retain the journal', async () => {
  const cases = [
    request => acknowledgement(request, { requestId: 'wrong_request_002' }),
    request => acknowledgement(request, { revision }),
    request => acknowledgement(request, { state: { ok: true, revision: nextRevision, source: { ...source, environment: 'production' } } }),
    request => acknowledgement(request, { state: { ok: true, revision: nextRevision, source: { ...source, spreadsheetId: 'another_anonymous_workbook_002' } } }),
  ];
  for (const response of cases) {
    const { storage, journal, request } = staged();
    await assert.rejects(send(journal, request, response(request)), /acknowledge this exact save|different workbook or environment/);
    assert.deepEqual(JSON.parse(stored(storage)).request, request);
  }
});

test('malformed canonical state is not an acknowledgement', async () => {
  const { storage, journal, request } = staged();
  await assert.rejects(sendJournaledSave({ journal, request, source, send: async () => acknowledgement(request), checkState: () => { throw new Error('Invalid workspace'); } }), /Invalid workspace/);
  assert.notEqual(stored(storage), null);
});

test('unavailable browser storage is a controlled write error while reads remain usable', () => {
  const journal = createPendingJournal({ getStorage: () => { throw new Error('SecurityError'); } });
  assert.match(journal.status(source).storageError, /session storage is unavailable/);
  assert.equal(journal.status(source).pendingSave, null);
  assert.throws(() => journal.prepare(initial, 'enquiry.save', draft()), /session storage is unavailable/);
  assert.doesNotThrow(() => journal.reload());
});

test('quota and silent storage failures stop dispatch before any request is sent', async () => {
  for (const setItem of [() => { throw new Error('QuotaExceededError'); }, () => {}]) {
    const storage = memoryStorage();
    storage.setItem = setItem;
    const journal = journalFor(storage);
    let calls = 0;
    await assert.rejects((async () => {
      const request = journal.prepare(initial, 'enquiry.save', draft());
      calls++;
      return send(journal, request, acknowledgement(request));
    })(), /Nothing was sent.*smaller file/);
    assert.equal(calls, 0);
    assert.match(journal.status(source).storageError, /recovery record/);
    assert.equal(journal.status(source).pendingSave, null);
  }
});

test('a verification-read failure retains a written record without dispatching it', () => {
  const storage = memoryStorage();
  const originalGet = storage.getItem;
  const originalSet = storage.setItem;
  let written = false;
  storage.setItem = (key, value) => { originalSet.call(storage, key, value); written = true; };
  storage.getItem = key => { if (written) throw new Error('Storage read unavailable'); return originalGet.call(storage, key); };
  const journal = journalFor(storage);
  assert.throws(() => journal.prepare(initial, 'enquiry.save', draft()), /Nothing was sent/);
  storage.getItem = originalGet;
  const restored = journalFor(storage, 'new');
  assert.equal(restored.recoveryRequest(source).requestId, 'anonymous_request_001');
});

test('corrupt or unsupported recovery records are preserved and block new writes', () => {
  const valid = staged().storage.getItem(PENDING_SAVE_STORAGE_KEY);
  const unsupported = JSON.stringify({ ...JSON.parse(valid), version: 2 });
  const invalidSource = JSON.stringify({ ...JSON.parse(valid), source: { ...source, environment: 'other' } });
  for (const raw of ['not JSON', unsupported, invalidSource]) {
    const storage = memoryStorage();
    storage.setItem(PENDING_SAVE_STORAGE_KEY, raw);
    const journal = journalFor(storage);
    assert.match(journal.status(source).storageError, /unreadable/);
    assert.throws(() => journal.prepare(initial, 'enquiry.save', draft()), /unreadable/);
    assert.equal(stored(storage), raw);
  }
});

test('a confirmed save stays successful if local cleanup fails, then recovers the same receipt', async () => {
  const { storage, journal, request } = staged();
  const remove = storage.removeItem;
  storage.removeItem = () => { throw new Error('Storage temporarily denied'); };
  const result = await send(journal, request, acknowledgement(request));
  assert.equal(result.revision, nextRevision);
  assert.equal(journal.status(source).pendingSave.acknowledged, true);
  assert.match(journal.status(source).storageError, /change was confirmed/);
  assert.throws(() => journal.prepare(initial, 'enquiry.save', { ...draft(), notes: 'Another change' }), /Recover that save/);
  storage.removeItem = remove;
  const reloaded = journalFor(storage, 'new');
  await recoverJournaledSave({ journal: reloaded, readState: async () => initial, send: original => send(reloaded, original, acknowledgement(original)) });
  assert.equal(stored(storage), null);
});

test('cleanup never removes a different pending request', () => {
  const { storage, journal, request } = staged();
  const replacement = JSON.parse(stored(storage));
  replacement.request.requestId = 'another_request_002';
  storage.setItem(PENDING_SAVE_STORAGE_KEY, JSON.stringify(replacement));
  assert.equal(journal.clear(request.requestId, { saved: true }), false);
  assert.equal(JSON.parse(stored(storage)).request.requestId, replacement.request.requestId);
});

test('a maximum supported file payload is retained byte-for-byte for exact retry', () => {
  const storage = memoryStorage();
  const base64 = Buffer.alloc(2 * 1024 * 1024, 17).toString('base64');
  const request = journalFor(storage).prepare(initial, 'document.upload', { id: 'anonymous_document_001', plotNo: 1, kind: 'document', name: 'example.pdf', mimeType: 'application/pdf', base64 });
  assert.equal(journalFor(storage, 'new').recoveryRequest(source).payload.base64, base64);
  assert.equal(JSON.parse(stored(storage)).request.requestId, request.requestId);
});

test('recovery with no journal cannot report a successful save', async () => {
  const journal = journalFor(memoryStorage());
  let calls = 0;
  await assert.rejects(recoverJournaledSave({ journal, readState: async () => initial, send: async () => { calls++; } }), /No pending save was sent; the saved records are unchanged/);
  assert.equal(calls, 0);
});

test('a definitively rejected global recovery preserves its draft through reload until explicit dismissal', async () => {
  const { storage, request } = staged();
  const reloaded = journalFor(storage, 'new');
  const failure = Object.assign(new Error('Review the changed revision'), { code: 'REVISION_CONFLICT', requestId: request.requestId, saveStatus: 'not_committed' });
  await assert.rejects(recoverJournaledSave({
    journal: reloaded, readState: async () => ({ ...initial, revision: nextRevision }),
    send: original => sendJournaledSave({ journal: reloaded, request: original, source, checkState, retainRejected: true, send: async () => { throw failure; } }),
  }), /Review the changed revision/);
  const afterReload = journalFor(storage, 'newer');
  const status = afterReload.status(source).pendingSave;
  assert.equal(status.notCommitted, true);
  assert.deepEqual(status.draft, request);
  assert.equal(status.rejectionMessage, failure.message);
  assert.throws(() => afterReload.prepare(initial, 'enquiry.save', draft()), /previous save was not applied/);
  assert.throws(() => afterReload.recoveryRequest(source), /previous save was not applied/);
  let calls = 0;
  await assert.rejects(recoverJournaledSave({ journal: afterReload, readState: async () => initial, send: async () => { calls++; } }), /previous save was not applied/);
  assert.equal(calls, 0);
  afterReload.discardRejected();
  assert.equal(stored(storage), null);
  assert.equal(afterReload.status(source).pendingSave, null);
  assert.doesNotThrow(() => afterReload.prepare(initial, 'enquiry.save', { ...draft(), notes: 'Reviewed correction' }));
});

test('an unknown save cannot be dismissed as a rejected draft', () => {
  const { storage, journal, request } = staged();
  assert.throws(() => journal.discardRejected(), /Only a change confirmed as not applied/);
  assert.deepEqual(JSON.parse(stored(storage)).request, request);
});

test('a definitive-rejection storage failure keeps the draft and its known outcome in the live tab', async () => {
  const { storage, journal, request } = staged();
  const setItem = storage.setItem;
  storage.setItem = () => { throw new Error('Quota exceeded'); };
  const failure = Object.assign(new Error('Not applied'), { code: 'INVALID_REQUEST', requestId: request.requestId, saveStatus: 'not_committed' });
  await assert.rejects(sendJournaledSave({ journal, request, source, checkState, retainRejected: true, send: async () => { throw failure; } }), /Not applied/);
  assert.match(journal.status(source).storageError, /could not store that outcome/);
  assert.deepEqual(journal.status(source).pendingSave.draft, request);
  journal.reload();
  assert.equal(journal.status(source).pendingSave.notCommitted, true);
  assert.throws(() => journal.recoveryRequest(source), /previous save was not applied/);
  storage.setItem = setItem;
  journal.discardRejected();
  assert.equal(stored(storage), null);
});
