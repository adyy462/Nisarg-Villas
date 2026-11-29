import { useCallback, useEffect, useRef, useState } from 'react';
import { createPendingJournal, isConfirmedRejection, recoverJournaledSave, RECOVERY_SOURCE_MISMATCH, sendJournaledSave } from './pending-journal';

function checkState(value) {
  if (!value || value.ok !== true || value.schemaVersion !== 2 || typeof value.revision !== 'string' || !value.source?.spreadsheetId || !['test', 'production'].includes(value.source.environment) || !Array.isArray(value.plots) || !Array.isArray(value.enquiries) || !Array.isArray(value.expenditures) || !value.capabilities || !Number.isFinite(Date.parse(value.loadedAt || ''))) throw new Error('The backend returned an unexpected workspace format.');
  return value;
}
async function parseResponse(response) {
  let body;
  try { body = await response.json(); } catch { throw new Error(`The server returned an unreadable response (HTTP ${response.status}).`); }
  if (!response.ok || body?.ok !== true) {
    const error = new Error(typeof body?.error === 'string' ? body.error : `The request failed (HTTP ${response.status}).`);
    error.code = body?.code;
    error.saveStatus = body?.saveStatus;
    error.requestId = body?.requestId;
    throw error;
  }
  return body;
}

export function useWorkspace() {
  const journal = useRef(null);
  if (!journal.current) journal.current = createPendingJournal();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingSave, setPendingSave] = useState(() => journal.current.status().pendingSave);
  const [storageError, setStorageError] = useState(() => journal.current.status().storageError);
  const stateRef = useRef(null);
  const activeRead = useRef(null);
  const generation = useRef(0);
  const saveInFlight = useRef(false);
  const mounted = useRef(true);

  const syncJournal = useCallback(() => {
    const status = journal.current.status(stateRef.current?.source);
    if (mounted.current) {
      setPendingSave(status.pendingSave);
      setStorageError(status.storageError);
    }
    return status;
  }, []);

  const accept = useCallback(next => {
    stateRef.current = next;
    const status = syncJournal();
    if (mounted.current) {
      setState(next);
      setError(status.pendingSave?.sourceMatches === false ? RECOVERY_SOURCE_MISMATCH : '');
    }
  }, [syncJournal]);

  // Internal reads may run while an explicit recovery holds the save lock.
  // The public refresh action below never races an in-flight save.
  const readWorkspace = useCallback(async () => {
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    const sequence = ++generation.current;
    const timer = setTimeout(() => controller.abort('timeout'), 65000);
    journal.current.reload();
    syncJournal();
    if (mounted.current) { setLoading(true); setError(''); }
    try {
      const response = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      const next = checkState(await parseResponse(response));
      if (mounted.current && sequence === generation.current) accept(next);
      // An aborted or superseded read must never authorize recovery.
      return sequence === generation.current && !controller.signal.aborted ? next : null;
    } catch (failure) {
      if (sequence === generation.current && mounted.current) setError(controller.signal.aborted ? 'The Sheet read timed out. Please refresh.' : failure.message || 'The Sheet could not be loaded.');
      return null;
    } finally {
      clearTimeout(timer);
      if (sequence === generation.current && mounted.current) setLoading(false);
    }
  }, [accept, syncJournal]);

  const refresh = useCallback(async () => {
    if (saveInFlight.current) return stateRef.current;
    return readWorkspace();
  }, [readWorkspace]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => { mounted.current = false; ++generation.current; activeRead.current?.abort(); };
  }, [refresh]);

  const submit = useCallback(async (request, source, { retainRejected = false } = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), 70000);
    try {
      const next = await sendJournaledSave({
        journal: journal.current, request, source, checkState, retainRejected,
        send: async original => {
          const response = await fetch('/api/mutate', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(original), signal: controller.signal });
          return parseResponse(response);
        },
      });
      accept(next);
      return next;
    } catch (failure) {
      if (controller.signal.aborted) throw new Error('The save timed out and may have completed. Use the recovery action to check the original request before entering another change.');
      throw failure;
    } finally {
      clearTimeout(timer);
      syncJournal();
    }
  }, [accept, syncJournal]);

  const beginSave = useCallback(() => {
    if (saveInFlight.current) throw new Error('Another save is in progress. Please wait for its acknowledgement.');
    saveInFlight.current = true;
    activeRead.current?.abort();
    ++generation.current;
    if (mounted.current) { setSaving(true); setLoading(false); }
  }, []);

  const finishSave = useCallback(() => {
    saveInFlight.current = false;
    if (mounted.current) setSaving(false);
    syncJournal();
  }, [syncJournal]);

  const recoverPending = useCallback(async () => {
    beginSave();
    try {
      // A fresh read binds the stored request to the same workbook and
      // environment. Recovery remains available while normal writes are off:
      // the backend can still acknowledge an already committed receipt.
      return await recoverJournaledSave({ journal: journal.current, readState: readWorkspace, send: (request, source) => submit(request, source, { retainRejected: true }) });
    } catch (failure) {
      if (mounted.current) setError(failure.message || 'The pending save could not be confirmed. Please retry recovery.');
      throw failure;
    } finally {
      finishSave();
    }
  }, [beginSave, finishSave, readWorkspace, submit]);

  const discardRecoveredDraft = useCallback(() => {
    if (saveInFlight.current) throw new Error('Wait for the current recovery to finish before dismissing a draft.');
    try {
      journal.current.discardRejected();
      if (mounted.current) setError('');
    } finally { syncJournal(); }
  }, [syncJournal]);

  const mutate = useCallback(async (operation, payload) => {
    const current = stateRef.current;
    if (!current || current.capabilities.write !== true) throw new Error('Saving is not enabled for this backend yet.');
    if (saveInFlight.current) throw new Error('Another save is in progress. Please wait for its acknowledgement.');
    let request;
    let recovering;
    try {
      journal.current.reload();
      recovering = Boolean(journal.current.status(current.source).pendingSave);
      request = journal.current.prepare(current, operation, payload);
    } finally {
      syncJournal();
    }
    // prepare persisted and verified the exact envelope before any POST.
    beginSave();
    let conflict = false;
    try {
      if (recovering) return await recoverJournaledSave({ journal: journal.current, readState: readWorkspace, send: submit });
      return await submit(request, current.source);
    } catch (failure) {
      conflict = isConfirmedRejection(failure, request) && ['REVISION_CONFLICT', 'RECONCILIATION_REQUIRED'].includes(failure.code);
      if (mounted.current) setError(failure.message || 'The save could not be confirmed. Please recover it before entering another change.');
      throw failure;
    } finally {
      finishSave();
      if (conflict && mounted.current) await refresh();
    }
  }, [beginSave, finishSave, readWorkspace, refresh, submit, syncJournal]);

  return { state, loading, error, saving, refresh, mutate, pendingSave, recoverPending, discardRecoveredDraft, storageError };
}
