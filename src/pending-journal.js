// Keep only the unacknowledged change in this tab. No credentials or workspace
// snapshots belong in browser storage. The backend's durable receipt remains
// the authority on whether a request was applied.
export const PENDING_SAVE_STORAGE_KEY = 'nisarg-workspace.pending-save.v1';
export const RECOVERY_REQUIRED = 'A previous save still needs confirmation. Recover that save before starting a different change.';
export const RECOVERY_SOURCE_MISMATCH = 'The pending save belongs to a different workbook or environment. Return to that workspace to recover it; no save was sent here.';
const REJECTED_DRAFT = 'The previous save was not applied. Review or download its preserved draft, then dismiss it before starting another change.';
const STORAGE_UNAVAILABLE = 'Browser session storage is unavailable. Saving is paused so an interrupted save can be recovered. Allow storage for this site, then refresh.';
const STORAGE_WRITE_FAILED = 'This browser could not keep the recovery record. Nothing was sent. Use a smaller file or make more session storage available, then retry.';
const STORAGE_INVALID = 'A previous save recovery record is unreadable. Saving is paused. Keep this tab open and ask an administrator to review it before clearing site data.';
const MAX_JOURNAL_LENGTH = 3_200_000;
const ID = /^[A-Za-z0-9_-]{8,100}$/;

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const copy = value => JSON.parse(JSON.stringify(value));
const validSource = source => object(source) && /^[A-Za-z0-9_-]{20,128}$/.test(source.spreadsheetId || '') && ['test', 'production'].includes(source.environment);
const sameSource = (left, right) => validSource(left) && validSource(right) && left.spreadsheetId === right.spreadsheetId && left.environment === right.environment;
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const sameChange = (request, operation, payload) => request.operation === operation && JSON.stringify(canonical(request.payload)) === JSON.stringify(canonical(copy(payload)));

function parseEntry(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_JOURNAL_LENGTH) throw new Error(STORAGE_INVALID);
  const entry = JSON.parse(raw);
  const request = entry?.request;
  if (entry?.version !== 1 || !validSource(entry.source) || !Number.isFinite(Date.parse(entry.createdAt || '')) || !object(request) || !ID.test(request.requestId || '') || !/^[a-f0-9]{64}$/.test(request.revision || '') || typeof request.operation !== 'string' || !/^[a-z]+\.[a-z]+$/.test(request.operation) || request.operation.length > 80 || !object(request.payload) || Object.keys(request).some(key => !['requestId', 'revision', 'operation', 'payload'].includes(key)) || (entry.saveStatus !== undefined && entry.saveStatus !== 'not_committed') || (entry.rejectionMessage !== undefined && (typeof entry.rejectionMessage !== 'string' || entry.rejectionMessage.length > 500))) throw new Error(STORAGE_INVALID);
  return entry;
}

export function createPendingJournal({ getStorage = () => globalThis.sessionStorage, uuid = () => globalThis.crypto.randomUUID(), now = () => new Date().toISOString() } = {}) {
  let entry = null;
  let storageError = '';
  let acknowledged = false;

  function storage() {
    const value = getStorage();
    if (!value || typeof value.getItem !== 'function' || typeof value.setItem !== 'function' || typeof value.removeItem !== 'function') throw new Error(STORAGE_UNAVAILABLE);
    return value;
  }

  function reload() {
    let raw;
    try { raw = storage().getItem(PENDING_SAVE_STORAGE_KEY); }
    catch { storageError = STORAGE_UNAVAILABLE; return; }
    try {
      let next = raw === null ? null : parseEntry(raw);
      // If persisting a definitive outcome failed, retain that knowledge in
      // this live tab. A page reload still has the original recoverable request.
      if (entry?.saveStatus === 'not_committed' && next?.request.requestId === entry.request.requestId && next.saveStatus !== 'not_committed') next = { ...next, saveStatus: entry.saveStatus, rejectionMessage: entry.rejectionMessage };
      if (next?.request.requestId !== entry?.request.requestId) acknowledged = false;
      entry = next;
      storageError = '';
    } catch { storageError = STORAGE_INVALID; }
  }

  function status(source) {
    return {
      pendingSave: entry ? {
        requestId: entry.request.requestId, operation: entry.request.operation,
        createdAt: entry.createdAt, acknowledged,
        sourceMatches: source ? sameSource(entry.source, source) : null,
        notCommitted: entry.saveStatus === 'not_committed',
        ...(entry.saveStatus === 'not_committed' ? { draft: copy(entry.request), rejectionMessage: entry.rejectionMessage || '' } : {}),
      } : null,
      storageError,
    };
  }

  function requireSource(source) {
    if (storageError) throw new Error(storageError);
    if (!validSource(source)) throw new Error('The workspace source has not been verified. Refresh before saving.');
    if (entry && !sameSource(entry.source, source)) throw new Error(RECOVERY_SOURCE_MISMATCH);
  }

  function prepare(state, operation, payload) {
    reload();
    requireSource(state?.source);
    if (entry) {
      if (entry.saveStatus === 'not_committed') throw new Error(REJECTED_DRAFT);
      if (!sameChange(entry.request, operation, payload)) throw new Error(RECOVERY_REQUIRED);
      return copy(entry.request);
    }
    const next = {
      version: 1, createdAt: now(),
      source: { spreadsheetId: state.source.spreadsheetId, environment: state.source.environment },
      request: { requestId: uuid(), revision: state.revision, operation, payload: copy(payload) },
    };
    const raw = JSON.stringify(next);
    // Validate our own serialization before it can become a recovery record.
    parseEntry(raw);
    let written = false;
    try {
      const target = storage();
      target.setItem(PENDING_SAVE_STORAGE_KEY, raw);
      written = true;
      if (target.getItem(PENDING_SAVE_STORAGE_KEY) !== raw) { written = false; throw new Error('Recovery record was not retained.'); }
      entry = next;
      acknowledged = false;
      storageError = '';
      return copy(next.request);
    } catch {
      // A setItem may have succeeded before a verification read failed. Keep
      // that candidate until storage can be read again; never dispatch here.
      entry = written ? next : null;
      storageError = STORAGE_WRITE_FAILED;
      throw new Error(storageError);
    }
  }

  function recoveryRequest(source) {
    reload();
    requireSource(source);
    if (!entry) return null;
    if (entry.saveStatus === 'not_committed') throw new Error(REJECTED_DRAFT);
    return copy(entry.request);
  }

  function preserveRejected(requestId, failure) {
    reload();
    if (!entry || entry.request.requestId !== requestId) return false;
    const next = { ...entry, saveStatus: 'not_committed', rejectionMessage: String(failure?.message || 'The backend confirmed that this change was not applied.').slice(0, 500) };
    entry = next;
    acknowledged = false;
    try {
      const target = storage();
      const raw = JSON.stringify(next);
      target.setItem(PENDING_SAVE_STORAGE_KEY, raw);
      if (target.getItem(PENDING_SAVE_STORAGE_KEY) !== raw) throw new Error('Outcome was not retained.');
      storageError = '';
      return true;
    } catch {
      storageError = 'The backend confirmed that this change was not applied, but this browser could not store that outcome. Keep this tab open and review or download the preserved draft.';
      return false;
    }
  }

  function clear(requestId, { saved = false } = {}) {
    reload();
    if (saved && entry?.request.requestId === requestId) acknowledged = true;
    if (!storageError && !entry) return true;
    if (storageError || entry.request.requestId !== requestId) {
      storageError = saved
        ? 'The change was confirmed, but its recovery record could not be cleared. Retry recovery before starting another save.'
        : 'The recovery record could not be cleared. Refresh and recover it before starting another save.';
      return false;
    }
    try {
      const target = storage();
      target.removeItem(PENDING_SAVE_STORAGE_KEY);
      if (target.getItem(PENDING_SAVE_STORAGE_KEY) !== null) throw new Error('Recovery record still exists.');
      entry = null;
      acknowledged = false;
      storageError = '';
      return true;
    } catch {
      storageError = saved
        ? 'The change was confirmed, but its recovery record could not be cleared. Retry recovery before starting another save.'
        : 'The recovery record could not be cleared. Refresh and recover it before starting another save.';
      return false;
    }
  }

  function discardRejected() {
    reload();
    if (storageError) throw new Error(storageError);
    if (!entry || entry.saveStatus !== 'not_committed') throw new Error('Only a change confirmed as not applied can be dismissed. Recover the pending save first.');
    if (!clear(entry.request.requestId)) throw new Error(storageError);
  }

  reload();
  return { reload, status, prepare, recoveryRequest, clear, preserveRejected, discardRejected };
}

export function checkSaveAcknowledgement(result, request, source, checkState) {
  if (result?.ok !== true || result.requestId !== request.requestId || result.revision !== result.state?.revision) throw new Error('The server did not acknowledge this exact save. Recover the pending save to check its result.');
  const state = checkState(result.state);
  if (!sameSource(source, state.source)) throw new Error('The save response belongs to a different workbook or environment. The pending save has been retained for recovery.');
  return state;
}

export function isConfirmedRejection(failure, request) {
  return failure?.saveStatus === 'not_committed' && failure.requestId === request.requestId;
}

export async function sendJournaledSave({ journal, request, source, send, checkState, retainRejected = false }) {
  try {
    const result = await send(request);
    const next = checkSaveAcknowledgement(result, request, source, checkState);
    // A storage-cleanup failure must not turn a confirmed save into a reported
    // failure. The retained record can safely recover the same receipt again.
    journal.clear(request.requestId, { saved: true });
    return next;
  } catch (failure) {
    if (isConfirmedRejection(failure, request)) {
      if (retainRejected) journal.preserveRejected(request.requestId, failure);
      else journal.clear(request.requestId);
    }
    throw failure;
  }
}

export async function recoverJournaledSave({ journal, readState, send }) {
  const state = await readState();
  if (!state) throw new Error('The current workspace could not be verified. The pending save was retained; retry recovery once the connection is restored.');
  const request = journal.recoveryRequest(state.source);
  // Storage may have become available again after a pre-dispatch storage error.
  if (!request) throw new Error('No pending save was sent; the saved records are unchanged.');
  return send(request, state.source);
}
