import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { LayoutDashboard, Wallet, Grid2X2, Users, ReceiptIndianRupee, FileBarChart2, Settings2, Search, ChevronRight, ChevronLeft, ChevronDown, Download, CheckCheck, Link2, ShieldCheck, FileText, IndianRupee, CircleCheck, CircleAlert, Printer, FolderOpen, RefreshCw, ExternalLink, Check, X, Plus } from 'lucide-react';
import { currency, plotTotals, portfolioTotals, groupBuyers, localDate, dateLabel } from './model.js';
import { Button, Money, StatusBadge, Modal, EmptyState } from './shared.jsx';
import { Overview, PlotDirectory, Enquiries, Expenditure, Reports } from './SecondaryViews.jsx';
import { PlotWorkspace, CreatePlot } from './PlotWorkspace.jsx';
import { useWorkspace } from './useWorkspace.js';
import { INTERNAL_APP, hasWorkspaceUnlock, unlockWorkspace, lockWorkspace } from './workspace-transport.js';

const NAVIGATION = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'schedules', label: 'Client schedules', icon: Wallet },
  { id: 'plots', label: 'Plot directory', icon: Grid2X2 },
  { id: 'enquiries', label: 'Enquiries', icon: Users },
  { id: 'expenditure', label: 'Expenditure', icon: ReceiptIndianRupee },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 }
];
const HEADINGS = {
  overview: ['Portfolio overview', 'A clear view of your plots, collections and outstanding balances.'],
  schedules: ['Client schedules', 'Buyer balances and recorded receipts from Plot Master.'],
  plots: ['Plot directory', 'Plot records from your connected Google Sheet.'],
  enquiries: ['Enquiries', 'Manage buyer interest, conversations and follow-ups.'],
  expenditure: ['Expenditure', 'Track project funding, expenditure and cash flow.'],
  reports: ['Project reports', 'A reconciled view of primary sale values, receipts and balances.']
};
function initials(name) { return name.replace(/\b(DR|MR|MRS|SIR)\.?\s*/gi, '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join(''); }
function displayName(name) { return name.replace(/\b\w+/g, word => word[0].toUpperCase() + word.slice(1).toLowerCase()); }
const clamp = n => Math.min(100, Math.max(0, Number(n) || 0));
const shown = value => value === null || value === undefined || value === '' ? 'Not recorded' : value;
function readTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return 'No successful read yet';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(date) + ' IST';
}
function sheetLink(source) {
  return source?.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(source.spreadsheetId)}/edit` : null;
}
function documentUrl(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}

function Metrics({ plots }) {
  const totals = portfolioTotals(plots);
  return <>
    <div className="metric-grid">
      <div className="metric-card"><div className="metric-label">Contract value<IndianRupee size={17} /></div><div className="metric-value"><Money value={totals.value} compact /></div><div className="metric-detail">{totals.financialCount} sale records · {totals.clientCount} clients</div></div>
      <div className="metric-card"><div className="metric-label">Amount received<CircleCheck size={17} /></div><div className="metric-value positive"><Money value={totals.received} compact /></div><div className="metric-detail">Recorded cheque / bank + cash totals</div></div>
      <div className="metric-card highlight"><div className="metric-label">Outstanding<Wallet size={17} /></div><div className="metric-value"><Money value={totals.balance} compact /></div><div className="metric-detail">Across {plots.filter(p => plotTotals(p).balance > 0).length} plots</div></div>
      <div className="metric-card"><div className="metric-label">Collection rate<CheckCheck size={17} /></div><div className="metric-value">{totals.percent.toFixed(1)}<span className="metric-percent">%</span></div><div className="progress-track" aria-label={`Collected ${totals.percent.toFixed(1)} percent`}><div className="progress-fill" style={{ width: `${clamp(totals.percent)}%` }} /></div><div className="metric-detail">Of total negotiated value</div></div>
    </div>
  </>;
}

function ClientSchedules({ plots, onOpenPlot, onExport }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [page, setPage] = useState(0);
  const groups = useMemo(() => groupBuyers(plots), [plots]);
  const filtered = groups.filter(g => {
    const query = search.toLowerCase().trim();
    const match = !query || `${g.name} ${g.city} ${g.plots.map(p => `${p.plotNo} ${p.client.notes}`).join(' ')}`.toLowerCase().includes(query);
    return match && (filter === 'all' || (filter === 'outstanding' ? g.totals.balance > 0 : g.totals.balance <= 0));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 8));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * 8, currentPage * 8 + 8);
  const changeFilter = value => { setFilter(value); setPage(0); };
  return <div className="view-stack"><Metrics plots={plots} />
    <section className="panel">
      <div className="panel-header"><div><h2>Buyer ledger <span className="count-label">{groups.length} clients</span></h2><p className="text-muted">Open a buyer to see their individual plot balances.</p></div><Button icon={Download} onClick={onExport}>Export</Button></div>
      <div className="toolbar"><div className="segmented" aria-label="Filter clients">
        {[['all', 'All clients'], ['outstanding', 'Outstanding'], ['settled', 'Settled / credit']].map(([id, label]) => <button type="button" key={id} className={filter === id ? 'active' : ''} aria-pressed={filter === id} onClick={() => changeFilter(id)}>{label}</button>)}
      </div><div className="search-field"><Search size={17} aria-hidden="true" /><input aria-label="Search clients or plot numbers" placeholder="Search client or plot…" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></div></div>
      <div className="table-wrap"><table className="data-table client-table"><thead><tr><th>Client / plots</th><th className="numeric">Contract value</th><th className="numeric">Received</th><th className="numeric">Outstanding</th><th>Payment position</th><th><span className="sr-only">View</span></th></tr></thead><tbody>
        {visible.map(group => <Fragment key={group.id}><tr className={`client-row ${expanded === group.id ? 'is-expanded' : ''}`}>
          <td><button type="button" className="client-identity" aria-expanded={expanded === group.id} onClick={() => setExpanded(expanded === group.id ? null : group.id)}><span className="client-avatar">{initials(group.name)}</span><span><span className="client-name">{displayName(group.name)}</span><span className="client-meta">Plot {group.plots.map(p => `#${p.plotNo}`).join(', ')} <span>·</span> {group.city || 'City not provided'}</span></span></button></td>
          <td className="numeric"><Money value={group.totals.value} compact /></td><td className="numeric"><Money value={group.totals.received} compact /></td><td className={`numeric ${group.totals.balance > 0 ? 'balance-due' : 'positive'}`}><Money value={group.totals.balance} compact /></td><td><span className={`status-badge ${group.totals.balance <= 0 ? 'settled' : 'outstanding'}`}>{group.totals.balance < 0 ? 'Credit balance' : group.totals.balance === 0 ? 'Settled' : 'In progress'}</span></td><td><button type="button" className="icon-button" aria-label={`Open ${group.name} schedules`} aria-expanded={expanded === group.id} onClick={() => setExpanded(expanded === group.id ? null : group.id)}>{expanded === group.id ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</button></td>
        </tr>{expanded === group.id && <tr className="expanded-client"><td colSpan={6}><div className="client-plots">{group.plots.map(plot => { const t = plotTotals(plot); return <div className="client-plot" key={plot.id}><div className="client-plot-top"><div><span className="chip">Plot #{plot.plotNo}</span><span className="subtle">{plot.areaSqFt.toLocaleString('en-IN')} sq.ft</span></div><StatusBadge status={plot.status} /></div><div className="mini-metrics"><div className="mini-stat"><span>Agreed value</span><Money value={t.value} /></div><div className="mini-stat"><span>Received</span><Money value={t.received} /></div><div className="mini-stat"><span>Balance</span><Money value={t.balance} /></div></div><div className="plot-actions"><Button onClick={() => onOpenPlot(plot.id)}>Manage plot</Button>{plot.archived && <span className="chip">Archived</span>}</div></div>; })}</div></td></tr>}</Fragment>)}
        {visible.length === 0 && <tr><td colSpan={6}><EmptyState icon={Search} title="No matching clients" description="Try another name, plot number or filter." /></td></tr>}
      </tbody></table></div>
      <div className="panel-footer"><span className="subtle">{filtered.length ? `${currentPage * 8 + 1}–${Math.min((currentPage + 1) * 8, filtered.length)}` : '0'} of {filtered.length} clients <span className="hide-small">· Amounts in ₹ lakh / crore</span></span><div className="pagination"><button type="button" className="icon-button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} /></button><span>{currentPage + 1} / {pages}</span><button type="button" className="icon-button" aria-label="Next page" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} /></button></div></div>
    </section>
    <div className="notice-strip"><ShieldCheck size={17} /><span>Payment position describes the recorded balance. Plot ownership and sale status are shown only when recorded in the source.</span></div>
  </div>;
}

function ConnectionDialog({ onClose, snapshot, loading, error, onRefresh, onExport }) {
  const link = sheetLink(snapshot?.source);
  return <Modal title="Your Google Sheet connection" subtitle="Records and confirmed changes are saved to your connected workbook." onClose={onClose}><div className="view-stack">
    <div className="connection-status"><span className="connection-icon"><Link2 size={28} /></span><div><h3>{loading ? 'Reading the Sheet…' : error ? 'The latest connection needs attention' : snapshot ? 'Google Sheet connected' : 'Connection not ready'}</h3><p className="text-muted">{snapshot ? `${snapshot.plots.length} plot records in the current workspace.` : 'Records appear after the first successful read.'}</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="key-value"><span>Environment</span><strong>{snapshot?.source?.environment === 'test' ? 'Test workbook' : snapshot?.source?.environment === 'production' ? 'Production workbook' : 'Not connected'}</strong></div>
    <div className="key-value"><span>Last successful read</span><strong>{readTime(snapshot?.loadedAt)}</strong></div>
    <div className="key-value"><span>Saving</span><strong>{snapshot?.capabilities?.write ? 'Enabled' : 'Connection required'}</strong></div>
    <div className="key-value"><span>Private uploads</span><strong>{snapshot?.capabilities?.upload ? 'Enabled · maximum 2 MiB per file' : 'Not available'}</strong></div>
    {link && <a href={link} target="_blank" rel="noopener noreferrer">Open connected Google Sheet <ExternalLink size={14} aria-hidden="true" /></a>}
    <div className="note-card"><h3>Confirmed saves</h3><p>The app confirms a change only after the Sheet acknowledges it. If a record changes while you are editing, your draft is retained and you can review the latest version.</p></div>
    <div className="export-options"><Button icon={RefreshCw} onClick={onRefresh} disabled={loading}>{loading ? 'Reading…' : 'Refresh from Sheet'}</Button>{snapshot && <Button icon={Download} onClick={onExport}>Export current ledger</Button>}</div>
  </div></Modal>;
}

function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function draftFields(value, prefix = '') {
  return Object.entries(value || {}).flatMap(([key, item]) => {
    if (key === 'id') return [];
    const label = `${prefix}${key.replace(/([A-Z])/g, ' $1')}`.replace(/^./, first => first.toUpperCase());
    if (key === 'base64') return [[`${prefix}Attached file`, 'File contents are included in the draft download.']];
    if (item && typeof item === 'object' && !Array.isArray(item)) return draftFields(item, `${label} · `);
    return [[label, Array.isArray(item) ? JSON.stringify(item) : String(item ?? '') || 'Blank']];
  });
}

function SaveRecoveryNotice({ pending, saving, loading, connected, onRecover, onDismiss }) {
  if (!pending || saving) return null;
  if (pending.notCommitted) return <section className="note-card" role="status"><h3>The previous change was not saved</h3><p>{pending.rejectionMessage || 'The backend confirmed that the change was not applied.'} Your submitted values are kept below. Download them if needed, then dismiss this draft and enter the corrected change.</p><details><summary>Review unsaved values</summary><dl>{draftFields(pending.draft?.payload).map(([label, value], index) => <div className="key-value" key={`${label}-${index}`}><dt>{label}</dt><dd style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{value}</dd></div>)}</dl></details><div className="heading-actions"><Button icon={Download} onClick={() => downloadFile(`nisarg-unsaved-draft-${localDate()}.json`, JSON.stringify(pending.draft, null, 2), 'application/json')}>Download unsaved draft</Button><Button onClick={onDismiss}>Dismiss unsaved draft</Button></div></section>;
  return <section className="note-card" role="status" aria-live="polite"><h3>{pending.acknowledged ? 'The save is confirmed; recovery cleanup is pending' : 'Confirm the previous save'}</h3><p>{pending.acknowledged ? 'The Sheet confirmed this change. Retry recovery to finish clearing its browser record before starting another save.' : 'The app kept the original submission because its result has not been confirmed. Retry that submission before making another change; it uses the same request so a completed save is not recorded twice. Keep this tab open until the result is confirmed.'}</p>{pending.sourceMatches === false && <p className="form-error">This pending save belongs to a different workbook or environment. Reconnect to its original workspace before recovering it.</p>}<Button icon={RefreshCw} variant="primary" disabled={loading || !connected || pending.sourceMatches === false} onClick={onRecover}>Retry and confirm previous save</Button></section>;
}

function WorkspacePasswordGate({ onUnlocked }) {
  const [password, setPassword] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const submit = async event => {
    event.preventDefault();
    if (working) return;
    setWorking(true); setError('');
    try {
      await unlockWorkspace(password);
      setPassword('');
      onUnlocked();
    } catch (failure) { setError(failure?.message || 'Could not unlock the workspace.'); }
    finally { setWorking(false); }
  };
  return <div className="nv-app" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f2f7f4' }}>
    <form onSubmit={submit} aria-label="Unlock Nisarg Villas" style={{ maxWidth: 420, width: '100%', background: '#fff', padding: 32, borderRadius: 18, boxShadow: '0 12px 40px rgba(12,50,38,.13)' }}>
      <div className="brand-mark" style={{ marginBottom: 18 }}>N<span>V</span></div>
      <h1 style={{ marginBottom: 8 }}>Unlock Nisarg Villas</h1>
      <p className="text-muted" style={{ marginBottom: 20 }}>Sign in with your approved Google account, then enter the workspace password to access plot and payment records.</p>
      <label htmlFor="nisarg-workspace-password" style={{ display: 'block', marginBottom: 8, fontWeight: 700 }}>Workspace password</label>
      <input id="nisarg-workspace-password" type="password" autoComplete="off" required minLength={1} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} style={{ boxSizing: 'border-box', width: '100%', border: '1px solid #bbcfc5', borderRadius: 8, padding: '12px 14px', marginBottom: 15 }} />
      {error && <p role="alert" className="form-error">{error}</p>}
      <Button type="submit" variant="primary" disabled={working || !password}>{working ? 'Checking…' : 'Unlock workspace'}</Button>
      <p className="text-muted" style={{ fontSize: 12, marginTop: 18 }}>This second lock does not replace your Google account sign-in. It expires automatically after inactivity.</p>
    </form>
  </div>;
}

export default function App() {
  const { state: snapshot, loading, error: failure, saving, refresh, mutate, pendingSave, recoverPending, discardRecoveredDraft, storageError } = useWorkspace();
  const [activeTab, setActiveTab] = useState('schedules');
  const [detailId, setDetailId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [toast, setToast] = useState('');
  const [unlocked, setUnlocked] = useState(() => !INTERNAL_APP || hasWorkspaceUnlock());
  const error = typeof failure === 'string' ? failure : failure?.message || '';
  const allPlots = snapshot?.plots || [];
  const plots = allPlots.filter(plot => includeArchived || !plot.archived);
  const archivedCount = allPlots.filter(plot => plot.archived).length;
  const totals = portfolioTotals(plots);
  const detail = allPlots.find(plot => plot.id === detailId);
  const financialView = !['enquiries', 'expenditure'].includes(activeTab);
  const writable = snapshot?.capabilities?.write === true;
  const refreshData = () => { Promise.resolve(refresh()).catch(() => {}); };
  const navigate = tab => { setActiveTab(tab); setDetailId(null); };
  const save = async (operation, payload) => {
    const result = await mutate(operation, payload);
    setToast('Saved to Google Sheets');
    return result;
  };
  const recoverSave = async () => {
    try {
      await recoverPending();
      setToast('Previous save confirmed in Google Sheets');
    } catch { /* The hook keeps the recovery error and original request visible. */ }
  };
  const dismissRecoveredDraft = () => {
    try { discardRecoveredDraft(); } catch { /* The hook retains any storage failure. */ }
  };
  useEffect(() => { if (!toast) return; const timeout = setTimeout(() => setToast(''), 5500); return () => clearTimeout(timeout); }, [toast]);
  const exportLedger = () => {
    if (!snapshot) return;
    const rows = [['Plot no', 'Archived', 'Status', 'Owner', 'City', 'Area sq.m', 'Area sq.ft', 'Rate per sq.ft', 'Contract value', 'Expected cheque', 'Expected cash', 'Received cheque', 'Received cash', 'Total received', 'Cheque balance', 'Cash balance', 'Total balance', 'Notes', 'Source read at'], ...plots.map(plot => { const values = plotTotals(plot); return [plot.plotNo, plot.archived ? 'Yes' : 'No', plot.status, plot.client.name, plot.client.city, plot.areaSqM, plot.areaSqFt, plot.financials.ratePerSqFt, values.value, values.expectedCheque, values.expectedCash, values.cheque, values.cash, values.received, values.chequeBalance, values.cashBalance, values.balance, plot.client.notes, snapshot.loadedAt]; })];
    const csv = rows.map(row => row.map(value => { const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value ?? ''); return `"${text.replaceAll('"', '""')}"`; }).join(',')).join('\r\n');
    downloadFile(`nisarg-villas-ledger-${localDate()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
  };
  const connectionLabel = saving ? 'Saving to Sheet…' : pendingSave ? 'Save needs confirmation' : loading ? 'Reading Sheet…' : error ? snapshot ? 'Connection needs attention' : 'Connection issue' : snapshot ? 'Sheet connected' : 'Not connected';
  if (INTERNAL_APP && !unlocked) return <WorkspacePasswordGate onUnlocked={() => { setUnlocked(true); Promise.resolve(refresh()).catch(() => {}); }} />;
  return <div className="nv-app">
    <aside className="sidebar"><div className="brand"><div className="brand-mark">N<span>V</span></div><div><span className="brand-name">NISARG VILLAS</span><span className="brand-caption">LAND & PAYMENTS</span></div></div><div className="workspace-pill"><span className="workspace-dot" /><span>Nisarg Villas · Plot Master</span></div><div className="nav-section-label">WORKSPACE</div><nav className="nav-items" aria-label="Main navigation">{NAVIGATION.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`nav-item ${activeTab === id ? 'active' : ''}`} aria-label={label} aria-current={activeTab === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={19} /><span className="nav-label">{label}</span>{snapshot && id === 'plots' && <span className="nav-count">{plots.length}</span>}{snapshot && id === 'schedules' && <span className="nav-count">{totals.clientCount}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="connection-card"><div><ShieldCheck size={18} /><span>Connected workspace</span></div><p>Plot records, payments and project ledgers saved to Google Sheets.</p><button type="button" onClick={() => setConnectionOpen(true)}>View data connection</button></div><button type="button" className="nav-item" aria-label="Settings and data connection" onClick={() => setConnectionOpen(true)}><Settings2 size={18} /><span className="nav-label">Settings & data</span></button><div className="sidebar-source">Nisarg Villas<br /><span>Project management workspace</span></div></div></aside>
    <div className="app-main"><header className="topbar"><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{NAVIGATION.find(item => item.id === activeTab).label}</strong></div><div className="topbar-actions"><span className="local-status"><ShieldCheck size={15} />Protected workspace</span>{INTERNAL_APP && <button type="button" className="connection-pill" onClick={() => { lockWorkspace(); window.location.reload(); }} aria-label="Lock Nisarg Villas">Lock app</button>}<button type="button" className="connection-pill" onClick={() => setConnectionOpen(true)}><Link2 size={15} /><span>{connectionLabel}</span></button></div></header><main className="page-content">
      <div className="page-heading"><div><span className="eyebrow">NISARG VILLAS</span><h1>{HEADINGS[activeTab][0]}</h1><p>{HEADINGS[activeTab][1]}</p></div><div className="heading-actions"><Button icon={RefreshCw} onClick={refreshData} disabled={loading || saving}>{loading ? 'Reading…' : 'Refresh'}</Button>{activeTab === 'schedules' && writable && <Button icon={Plus} variant="primary" onClick={() => setCreateOpen(true)}>New plot</Button>}{activeTab === 'reports' && snapshot && <Button icon={Printer} onClick={() => window.print()}>Print report</Button>}</div></div>
      {snapshot?.source?.environment === 'test' && <div className="notice-strip"><ShieldCheck size={18} /><span>Test workspace — changes are saved to the test workbook, separate from production records.</span></div>}
      <SaveRecoveryNotice pending={pendingSave} saving={saving} loading={loading} connected={Boolean(snapshot)} onRecover={recoverSave} onDismiss={dismissRecoveredDraft} />
      {storageError && <section className="note-card" role="alert"><h3>Save recovery needs browser storage</h3><p>{storageError}</p></section>}
      {snapshot && financialView && <div className="workspace-state-bar"><span>{includeArchived ? 'Showing active and archived plot records.' : 'Showing active plot records.'}{archivedCount > 0 && ` ${archivedCount} archived.`}</span><label className="pw-check"><input type="checkbox" checked={includeArchived} onChange={event => setIncludeArchived(event.target.checked)} />Include archived plots</label></div>}
      {error && <div className="note-card" role="alert"><h3>{snapshot ? 'The latest request needs attention' : 'Google Sheet could not be loaded'}</h3><p>{error}</p>{snapshot && <p>Records below were last read on {readTime(snapshot.loadedAt)}.</p>}<Button icon={RefreshCw} onClick={refreshData} disabled={loading || saving}>{loading ? 'Retrying…' : 'Retry connection'}</Button></div>}
      {loading && <p className="subtle" role="status" aria-live="polite">{snapshot ? 'Refreshing the connected records…' : 'Reading records from Google Sheets…'}</p>}
      {!snapshot && !loading && <section className="panel"><EmptyState icon={CircleAlert} title="No live records available" description="Connect to the Sheet to display and manage your records. No sample data is substituted." /></section>}
      {snapshot && <>
        {activeTab === 'schedules' && <ClientSchedules plots={plots} onOpenPlot={setDetailId} onExport={exportLedger} />}
        {activeTab === 'overview' && <Overview plots={plots} onOpenPlot={setDetailId} onNavigate={navigate} />}
        {activeTab === 'plots' && <PlotDirectory plots={plots} onOpenPlot={setDetailId} onCreatePlot={writable ? () => setCreateOpen(true) : undefined} />}
        {activeTab === 'reports' && <Reports plots={plots} onOpenPlot={setDetailId} onExport={exportLedger} />}
        {activeTab === 'enquiries' && <Enquiries records={snapshot.enquiries || []} plots={allPlots} mutate={save} saving={saving} revision={snapshot.revision} />}
        {activeTab === 'expenditure' && <Expenditure records={snapshot.expenditures || []} plots={allPlots} mutate={save} saving={saving} revision={snapshot.revision} />}
        {Array.isArray(snapshot.warnings) && snapshot.warnings.length > 0 && <details className="note-card"><summary>Source data notes ({snapshot.warnings.length})</summary><ul>{snapshot.warnings.map((warning, index) => <li key={index}>{typeof warning === 'string' ? warning : warning?.message || 'A source record needs review.'}</li>)}</ul></details>}
      </>}
      <footer className="page-footer"><span>Source: Google Sheets · {snapshot?.source?.sheetName || 'Plot Master'}</span><span>{snapshot ? `Last successful read: ${readTime(snapshot.loadedAt)}` : 'Awaiting connection'}</span></footer>
    </main></div>
    {detail && <PlotWorkspace key={detail.id} plot={detail} source={snapshot.source} mutate={save} saving={saving} capabilities={snapshot.capabilities} revision={snapshot.revision} onClose={() => setDetailId(null)} />}
    {createOpen && <CreatePlot existingPlotNumbers={allPlots.map(plot => plot.plotNo)} mutate={save} saving={saving} onClose={() => setCreateOpen(false)} onCreated={(result, plotNo) => { setCreateOpen(false); setActiveTab('plots'); const created = result?.plots?.find(plot => plot.plotNo === plotNo); if (created) setDetailId(created.id); }} />}
    {connectionOpen && <ConnectionDialog onClose={() => setConnectionOpen(false)} snapshot={snapshot} loading={loading} error={error} onRefresh={refreshData} onExport={exportLedger} />}
    {toast && <div className="workspace-saved" role="status"><Check size={18} /><span>{toast}</span><button className="icon-button" type="button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
  </div>;
}
