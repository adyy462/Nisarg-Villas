import React, { useEffect, useRef, useState } from 'react';
import { Download, MapPinned } from 'lucide-react';
import { INTERNAL_APP, createManagedFileObjectURL, managedFileHref, readManagedFile } from './workspace-transport.js';

function useManagedFile(file, source, automatic = false) {
  const [status, setStatus] = useState({ loading: false, ready: null, error: '' });
  const current = useRef({ version: 0, controller: null, ready: null, mounted: false });
  const key = `${source?.spreadsheetId || ''}:${source?.environment || ''}:${file?.id || ''}:${file?.updatedAt || ''}`;

  const release = () => {
    const state = current.current;
    state.version++;
    state.controller?.abort();
    state.controller = null;
    state.ready?.revoke();
    state.ready = null;
  };
  const prepare = async () => {
    const state = current.current;
    if (!state.mounted || state.controller || state.ready || !file?.fileId) return;
    const controller = new AbortController();
    state.controller = controller;
    const version = state.version;
    const timer = setTimeout(() => controller.abort('timeout'), 65000);
    setStatus({ loading: true, ready: null, error: '' });
    try {
      const value = await readManagedFile(file.id, source, { signal: controller.signal });
      if (automatic && !value.mimeType.startsWith('image/')) throw new Error('The drawing is not an image. Use its download button to view the file.');
      if (!state.mounted || version !== state.version || controller.signal.aborted) return;
      const ready = createManagedFileObjectURL(value);
      state.ready = ready;
      setStatus({ loading: false, ready, error: '' });
    } catch (error) {
      if (state.mounted && version === state.version) setStatus({ loading: false, ready: null, error: controller.signal.aborted ? 'The attachment took too long to load. Please try again.' : error.message || 'The attachment could not be loaded.' });
    } finally {
      clearTimeout(timer);
      if (version === state.version) state.controller = null;
    }
  };

  useEffect(() => {
    current.current.mounted = true;
    release();
    setStatus({ loading: false, ready: null, error: '' });
    if (INTERNAL_APP && automatic && file?.fileId) prepare();
    return () => { current.current.mounted = false; release(); };
  }, [key, automatic]);
  return { ...status, prepare };
}

export function ManagedFileAction({ file, source, readyLabel = 'Download', prepareLabel = 'Prepare download' }) {
  const { loading, ready, error, prepare } = useManagedFile(file, source);
  if (!INTERNAL_APP) return <a className="button small" href={managedFileHref(file.id)} target="_blank" rel="noopener noreferrer"><Download size={15} />Open</a>;
  return <div className="view-stack">
    {/* The explicit ready link keeps navigation/download in a user gesture.
        Never open a popup after awaiting a Google RPC callback. */}
    {ready
      ? <a className="button small" href={ready.url} download={ready.name} target="_blank" rel="noopener noreferrer"><Download size={15} />{readyLabel}</a>
      : <button type="button" className="button small" disabled={loading} onClick={prepare}><Download size={15} />{loading ? 'Preparing…' : prepareLabel}</button>}
    {error && <span className="pw-form-error" role="alert">{error}</span>}
  </div>;
}

export function ManagedFileImage({ file, source, alt }) {
  const { loading, ready, error, prepare } = useManagedFile(file, source, true);
  const [imageError, setImageError] = useState(false);
  useEffect(() => setImageError(false), [file.id, file.updatedAt, ready?.url]);
  const url = INTERNAL_APP ? ready?.url : managedFileHref(file.id, { inline: true });
  if (url && !imageError) return <img src={url} alt={alt} onError={() => setImageError(true)} />;
  return <>
    <MapPinned size={35} />
    {loading && <span className="text-muted" role="status">Loading drawing…</span>}
    {(error || imageError) && <span className="text-muted" role="status">{error || 'The drawing preview is unavailable. Its file can still be downloaded.'}</span>}
    {INTERNAL_APP && error && !loading && <button type="button" className="button small" onClick={prepare}>Retry preview</button>}
  </>;
}
