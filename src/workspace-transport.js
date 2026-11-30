// Internal builds use Google's authenticated HTML-service bridge exclusively.
// The HTTP adapter remains available to the separately built hosted application.
export const INTERNAL_APP = typeof __NISARG_INTERNAL_APP__ !== 'undefined' && __NISARG_INTERNAL_APP__ === true;
export const MAX_MANAGED_FILE_BYTES = 2 * 1024 * 1024;
// Unlock token lives only in JS memory, never in localStorage, GitHub or URL.
let internalAccessToken = '';
export const hasWorkspaceUnlock = () => Boolean(internalAccessToken);
export function lockWorkspace() { internalAccessToken = ''; }
export function unlockWorkspace(password, { getBridge = () => globalThis.google?.script?.run } = {}) {
  if (!INTERNAL_APP) return Promise.resolve();
  return new Promise((resolve, reject) => {
    try {
      const bridge = getBridge();
      if (!bridge || typeof bridge.withSuccessHandler !== 'function') throw failure('INTERNAL_BRIDGE_UNAVAILABLE', 'Open the internal Google app link.');
      bridge.withSuccessHandler(result => {
        if (result?.ok !== true || !/^[A-Za-z0-9_-]{32,128}$/.test(result.accessToken || '')) {
          reject(failure(result?.code || 'APP_LOCKED', result?.error || 'The workspace was not unlocked.')); return;
        }
        internalAccessToken = result.accessToken;
        resolve(true);
      }).withFailureHandler(() => reject(failure('INTERNAL_RPC_FAILURE', 'Google could not check the password.'))).nisargInternalUnlock(password);
    } catch (error) { reject(error); }
  });
}
const FILE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const failure = (code, message) => Object.assign(new Error(message), { code });
const abortFailure = () => Object.assign(new Error('The request was interrupted. A save may still have completed; recover its original request.'), { name: 'AbortError', code: 'ABORTED' });

function targetOf(source) {
  if (!object(source) || !/^[A-Za-z0-9_-]{20,128}$/.test(source.spreadsheetId || '') || !['test', 'production'].includes(source.environment)) throw failure('SOURCE_MISMATCH', 'The current workbook has not been verified. Refresh before continuing.');
  return { spreadsheetId: source.spreadsheetId, environment: source.environment };
}
const sameSource = (actual, expected) => actual?.spreadsheetId === expected.spreadsheetId && actual?.environment === expected.environment;

function stateResult(value, source) {
  if (!object(value) || value.ok !== true || value.schemaVersion !== 2 || !/^[a-f0-9]{64}$/.test(value.revision || '') || !Number.isFinite(Date.parse(value.loadedAt || '')) || !Array.isArray(value.plots) || !Array.isArray(value.enquiries) || !Array.isArray(value.expenditures) || !object(value.capabilities) || typeof value.capabilities.write !== 'boolean' || typeof value.capabilities.upload !== 'boolean' || value.source?.sheetName !== 'Plot Master' || value.source?.readOnly !== !value.capabilities.write) throw failure('INVALID_BACKEND_RESPONSE', 'The backend returned an unexpected workspace format.');
  const actual = targetOf(value.source);
  if (source && !sameSource(actual, targetOf(source))) throw failure('SOURCE_MISMATCH', 'The response belongs to a different workbook or environment. No data was accepted.');
  return value;
}

function backendResult(body, { internal, request, source } = {}) {
  if (!object(body) || typeof body.ok !== 'boolean') throw failure('INVALID_BACKEND_RESPONSE', 'The backend returned an unreadable response.');
  if (body.ok) return body;
  const error = failure(typeof body.code === 'string' ? body.code : 'BACKEND_FAILURE', typeof body.error === 'string' ? body.error.slice(0, 500) : 'The backend could not confirm this request.');
  // Only a verified rejection of this exact pending request may clear its
  // recovery journal. Bridge/timeout/shape/source failures remain unknown.
  if (request && body.saveStatus === 'not_committed' && body.requestId === request.requestId && (!internal || (body.schemaVersion === 2 && sameSource(body, targetOf(source))))) {
    error.saveStatus = 'not_committed';
    error.requestId = request.requestId;
  }
  throw error;
}

async function httpResult(response, context) {
  let body;
  try { body = await response.json(); }
  catch { throw failure('INVALID_BACKEND_RESPONSE', `The server returned an unreadable response (HTTP ${response.status}).`); }
  if (!response.ok && body?.ok === true) throw failure('INVALID_BACKEND_RESPONSE', `The request failed (HTTP ${response.status}).`);
  return backendResult(body, context);
}

function fileSignature(bytes, mimeType) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (mimeType === 'application/pdf') return ascii(0, 5) === '%PDF-';
  if (mimeType === 'image/png') return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  if (mimeType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return mimeType === 'image/webp' && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
}

function checkedFile(bytes, mimeType, name, documentId) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_MANAGED_FILE_BYTES || !FILE_TYPES.has(mimeType) || !fileSignature(bytes, mimeType)) throw failure('INVALID_FILE_RESPONSE', 'The attachment did not pass its file type or size check.');
  const filename = String(name || 'document').replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 180) || 'document';
  return { documentId, name: filename, mimeType, size: bytes.length, bytes, blob: new Blob([bytes], { type: mimeType }) };
}

export function validateManagedFileResponse(value, documentId, source) {
  const target = targetOf(source);
  if (!object(value) || value.ok !== true || value.schemaVersion !== 2 || !sameSource(value, target) || value.documentId !== documentId) throw failure('SOURCE_MISMATCH', 'The attachment response does not match this workbook and document.');
  if (!DOCUMENT_ID.test(documentId || '') || !FILE_TYPES.has(value.mimeType) || !Number.isSafeInteger(value.size) || value.size < 1 || value.size > MAX_MANAGED_FILE_BYTES || typeof value.base64 !== 'string' || value.base64.length > Math.ceil(MAX_MANAGED_FILE_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.base64)) throw failure('INVALID_FILE_RESPONSE', 'The attachment response has invalid file metadata.');
  let binary;
  try { binary = globalThis.atob(value.base64); }
  catch { throw failure('INVALID_FILE_RESPONSE', 'The attachment contents could not be decoded.'); }
  if (binary.length !== value.size || globalThis.btoa(binary) !== value.base64) throw failure('INVALID_FILE_RESPONSE', 'The attachment contents do not match the reported size or encoding.');
  return checkedFile(Uint8Array.from(binary, character => character.charCodeAt(0)), value.mimeType, value.name, documentId);
}

export function createManagedFileObjectURL(file, urlApi = globalThis.URL) {
  if (!file?.blob || !FILE_TYPES.has(file.mimeType) || !file.size || file.size > MAX_MANAGED_FILE_BYTES) throw failure('INVALID_FILE_RESPONSE', 'The attachment is not ready to download.');
  const url = urlApi.createObjectURL(file.blob);
  let revoked = false;
  return { url, name: file.name, mimeType: file.mimeType, revoke() { if (!revoked) { revoked = true; urlApi.revokeObjectURL(url); } } };
}

export function createWorkspaceTransport({ internal = INTERNAL_APP, getBridge = () => globalThis.google?.script?.run, fetcher = (...args) => globalThis.fetch(...args) } = {}) {
  function rpc(input, { signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(abortFailure()); return; }
      let settled = false;
      const finish = (callback, value) => { if (settled) return; settled = true; signal?.removeEventListener('abort', abort); callback(value); };
      const abort = () => finish(reject, abortFailure());
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const bridge = getBridge();
        if (!bridge || typeof bridge.withSuccessHandler !== 'function' || typeof bridge.withFailureHandler !== 'function') throw failure('INTERNAL_BRIDGE_UNAVAILABLE', 'Open this internal app from its Google Apps Script link. The authenticated connection is unavailable.');
        const runner = bridge
          .withSuccessHandler(value => finish(resolve, value))
          .withFailureHandler(() => finish(reject, failure('INTERNAL_RPC_FAILURE', 'Google could not acknowledge the request. If you were saving, recover the original pending save before trying another change.')));
        if (typeof runner?.nisargInternalRequest !== 'function') throw failure('INTERNAL_BRIDGE_UNAVAILABLE', 'The internal app connection is unavailable. Reload its Google Apps Script page.');
        if (INTERNAL_APP && !internalAccessToken) throw failure('APP_LOCKED', 'Unlock this workspace first.');
        runner.nisargInternalRequest(INTERNAL_APP ? { ...input, accessToken: internalAccessToken } : input);
      } catch (error) {
        // An exception thrown by the bridge is a transport outcome, even if
        // it happens to carry fields resembling a backend rejection.
        finish(reject, error?.code === 'INTERNAL_BRIDGE_UNAVAILABLE'
          ? failure('INTERNAL_BRIDGE_UNAVAILABLE', error.message)
          : failure('INTERNAL_RPC_FAILURE', 'The internal app could not confirm the request. Any pending save is retained for recovery.'));
      }
    });
  }

  async function readWorkspace({ signal, source } = {}) {
    const target = source ? targetOf(source) : null;
    const body = internal
      ? backendResult(await rpc({ action: 'readState', ...(target ? { target } : {}) }, { signal }), { internal })
      : await httpResult(await fetcher('/api/state', { credentials: 'same-origin', cache: 'no-store', signal }), { internal });
    return stateResult(body, source);
  }

  async function mutateWorkspace(original, source, { signal } = {}) {
    const target = targetOf(source);
    const context = { internal, request: original, source };
    const body = internal
      ? backendResult(await rpc({ action: 'mutate', requestId: original.requestId, revision: original.revision, operation: original.operation, payload: original.payload, target }, { signal }), context)
      : await httpResult(await fetcher('/api/mutate', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(original), signal }), context);
    if (body.requestId !== original.requestId || body.revision !== body.state?.revision || (internal && (body.schemaVersion !== 2 || body.spreadsheetId !== target.spreadsheetId))) throw failure('INVALID_BACKEND_RESPONSE', 'The server did not acknowledge this exact save. The pending request has been retained for recovery.');
    stateResult(body.state, source);
    return body;
  }

  async function readManagedFile(documentId, source, { signal } = {}) {
    const target = targetOf(source);
    if (!DOCUMENT_ID.test(documentId || '')) throw failure('INVALID_REQUEST', 'Choose a valid attached document.');
    if (internal) {
      const result = backendResult(await rpc({ action: 'readFile', documentId, target }, { signal }), { internal });
      return validateManagedFileResponse(result, documentId, source);
    }
    const response = await fetcher('/api/file?documentId=' + encodeURIComponent(documentId), { credentials: 'same-origin', cache: 'no-store', signal });
    if (!response.ok) { await httpResult(response, { internal }); throw failure('INVALID_FILE_RESPONSE', 'The attachment could not be loaded.'); }
    const mimeType = response.headers.get('content-type')?.split(';')[0].trim();
    const declared = Number(response.headers.get('content-length'));
    if (declared > MAX_MANAGED_FILE_BYTES) throw failure('INVALID_FILE_RESPONSE', 'The attachment exceeds the download limit.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    return checkedFile(bytes, mimeType, 'document', documentId);
  }

  return { internal, readWorkspace, mutateWorkspace, readManagedFile };
}

const transport = createWorkspaceTransport();
export const readWorkspace = options => transport.readWorkspace(options);
export const mutateWorkspace = (original, source, options) => transport.mutateWorkspace(original, source, options);
export const readManagedFile = (documentId, source, options) => transport.readManagedFile(documentId, source, options);
export async function prepareManagedFileDownload(documentId, source, options) {
  return createManagedFileObjectURL(await readManagedFile(documentId, source, options));
}
export function managedFileHref(documentId, { inline = false } = {}) {
  if (INTERNAL_APP || !DOCUMENT_ID.test(documentId || '')) return null;
  return '/api/file?documentId=' + encodeURIComponent(documentId) + (inline ? '&inline=1' : '');
}
