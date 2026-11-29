import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { LayoutDashboard, Wallet, Grid2X2, Users, ReceiptIndianRupee, FileBarChart2, Settings2, Search, ChevronRight, ChevronLeft, ChevronDown, Download, CheckCheck, Link2, ShieldCheck, FileText, IndianRupee, CircleCheck, CircleAlert, Printer, FolderOpen, RefreshCw, ExternalLink } from 'lucide-react';
import { currency, plotTotals, portfolioTotals, groupBuyers, localDate, dateLabel } from './model.js';
import { Button, Money, StatusBadge, Modal, EmptyState } from './shared.jsx';
import { Overview, PlotDirectory, Enquiries, Expenditure, Reports } from './SecondaryViews.jsx';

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
  enquiries: ['Enquiries', 'This section is awaiting its data connection.'],
  expenditure: ['Expenditure', 'This section uses a separate data connection.'],
  reports: ['Project reports', 'A reconciled view of primary sale values, receipts and balances.']
};
function initials(name) { return name.replace(/\b(DR|MR|MRS|SIR)\.?\s*/gi, '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join(''); }
function displayName(name) { return name.replace(/\b\w+/g, word => word[0].toUpperCase() + word.slice(1).toLowerCase()); }
const clamp = n => Math.min(100, Math.max(0, Number(n) || 0));
const HISTORY_NOTICE = 'Payment dates and itemized history are not stored in the Sheet.';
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
        </tr>{expanded === group.id && <tr className="expanded-client"><td colSpan={6}><div className="client-plots">{group.plots.map(plot => { const t = plotTotals(plot); return <div className="client-plot" key={plot.id}><div className="client-plot-top"><div><span className="chip">Plot #{plot.plotNo}</span><span className="subtle">{plot.areaSqFt.toLocaleString('en-IN')} sq.ft</span></div><StatusBadge status={plot.status} /></div><div className="mini-metrics"><div className="mini-stat"><span>Agreed value</span><Money value={t.value} /></div><div className="mini-stat"><span>Received</span><Money value={t.received} /></div><div className="mini-stat"><span>Balance</span><Money value={t.balance} /></div></div><div className="plot-actions"><Button onClick={() => onOpenPlot(plot.id)}>View plot details</Button><span className="subtle">Read-only</span></div></div>; })}</div></td></tr>}</Fragment>)}
        {visible.length === 0 && <tr><td colSpan={6}><EmptyState icon={Search} title="No matching clients" description="Try another name, plot number or filter." /></td></tr>}
      </tbody></table></div>
      <div className="panel-footer"><span className="subtle">{filtered.length ? `${currentPage * 8 + 1}–${Math.min((currentPage + 1) * 8, filtered.length)}` : '0'} of {filtered.length} clients <span className="hide-small">· Amounts in ₹ lakh / crore</span></span><div className="pagination"><button type="button" className="icon-button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} /></button><span>{currentPage + 1} / {pages}</span><button type="button" className="icon-button" aria-label="Next page" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} /></button></div></div>
    </section>
    <div className="notice-strip"><ShieldCheck size={17} /><span>Payment position describes the recorded balance. Plot ownership and sale status are shown only when recorded in the source.</span></div>
  </div>;
}
function TransactionTable({ entries }) {
  return <div className="table-wrap"><table className="data-table ledger-table"><thead><tr><th>Recorded date</th><th>Mode</th><th>Reference / note</th><th className="numeric">Amount</th></tr></thead><tbody>{entries.map((entry, index) => <tr key={entry.id || index}><td className="nowrap">{dateLabel(entry)}</td><td><span className={`chip ${entry.mode === 'Cash' ? 'cash-chip' : ''}`}>{entry.mode === 'Cheque' ? 'Bank / cheque' : shown(entry.mode)}</span></td><td className="notes-cell">{entry.reference || entry.note || '—'}{entry.amount < 0 && <span className="cell-secondary">Reversal / adjustment</span>}</td><td className={`numeric ${entry.amount < 0 ? 'negative' : ''}`}><Money value={entry.amount} /></td></tr>)}</tbody></table></div>;
}

function PlotDetail({ plot, onClose }) {
  const [tab, setTab] = useState('payments');
  const totals = plotTotals(plot);
  const history = plot.financials.paymentHistory || [];
  const aggregateOnly = plot.financials.historyStatus === 'aggregate-only';
  const documents = plot.client.documents || [];
  const legacy = Object.entries(plot.legacyColumns || {}).filter(([, value]) => value !== null && value !== undefined && value !== '');
  const tabs = [['payments', 'Payment totals'], ['details', 'Plot details'], ['documents', 'Documents']];
  if (legacy.length) tabs.push(['other', 'Other saved ledgers']);
  return <Modal wide title={`Plot #${plot.plotNo}`} subtitle={plot.client.name ? displayName(plot.client.name) : 'Owner not recorded'} onClose={onClose}>
    <div className="detail-header"><div className="detail-header-meta"><StatusBadge status={plot.status || 'Not recorded'} /><span className="subtle">{Number(plot.areaSqFt).toLocaleString('en-IN')} sq.ft · {plot.client.city || 'City not recorded'}</span></div><span className="chip">Read-only</span></div>
    <div className="detail-summary"><div><span>Contract value</span><Money value={totals.value} /></div><div><span>Received</span><Money value={totals.received} className="positive" /></div><div><span>{totals.balance < 0 ? 'Credit balance' : 'Outstanding'}</span><Money value={totals.balance} /></div></div>
    <div className="detail-tabs" aria-label="Plot sections">{tabs.map(([id, label]) => <button key={id} type="button" className={tab === id ? 'active' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === 'payments' && <div className="view-stack">
      <div className="ledger-actions"><div><h3>Primary sale payment totals</h3><p className="subtle">Recorded amounts from Plot Master</p></div></div>
      <div className="mini-metrics"><div className="mini-stat"><span>Cheque / bank received</span><Money value={totals.cheque} /></div><div className="mini-stat"><span>Cash received</span><Money value={totals.cash} /></div><div className="mini-stat"><span>Cheque / cash due</span><span><Money value={totals.chequeBalance} /> / <Money value={totals.cashBalance} /></span></div></div>
      {aggregateOnly ? <div className="notice-strip"><CircleAlert size={18} /><span>{HISTORY_NOTICE} The received amounts above are aggregate totals.</span></div> : history.length ? <><TransactionTable entries={history} />{plot.financials.historyStatus === 'itemized-unreconciled' && <div className="notice-strip"><CircleAlert size={18} /><span>Itemized entries do not reconcile to the Sheet’s received totals. Summary balances use the recorded aggregate totals.</span></div>}</> : <EmptyState icon={ReceiptIndianRupee} title="No itemized entries supplied" description="This read did not include individual payment records." />}
      <div className="note-card"><h3>Agreement & special notes</h3><p>{plot.client.notes || 'No special notes are recorded in the Sheet.'}</p></div>
    </div>}
    {tab === 'details' && <div className="facts-grid">{[['Owner / allocation', plot.client.name], ['City', plot.client.city], ['Plot status', plot.status], ['Area (sq.m)', plot.areaSqM], ['Area (sq.ft)', plot.areaSqFt], ['Rate per sq.ft', currency(plot.financials.ratePerSqFt)], ['Expected cheque / bank', currency(totals.expectedCheque)], ['Expected cash', currency(totals.expectedCash)], ['Survey', plot.surveyNo], ['Phone', plot.client.phone], ['Email', plot.client.email]].map(([label, value]) => <div className="fact" key={label}><span>{label}</span><strong>{shown(value)}</strong></div>)}</div>}
    {tab === 'documents' && <div className="view-stack"><h3>Documents recorded in the Sheet</h3>{documents.length ? documents.map((doc, index) => { const url = documentUrl(doc.url); return <div className="list-row" key={doc.id || index}><FileText size={20} />{url ? <a href={url} target="_blank" rel="noopener noreferrer">{doc.name || 'Open document'}</a> : <span>{doc.name || 'Document'} · link unavailable</span>}</div>; }) : <EmptyState icon={FolderOpen} title="No document links recorded" description="This read did not include document links. Document changes are unavailable in read-only mode." />}</div>}
    {tab === 'other' && <div className="view-stack"><div className="notice-strip"><CircleAlert size={18} /><span>Saved ledger content is displayed as recorded and is not included in primary sale totals.</span></div>{legacy.map(([key, value]) => <div className="note-card" key={key}><h3>{key === 'payoutSubLedger' ? 'Paid against plot sub-ledger' : key === 'resaleSchedule' ? 'Resale schedule' : key}</h3><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{typeof value === 'string' ? value : JSON.stringify(value)}</p></div>)}</div>}
  </Modal>;
}

function ConnectionDialog({ onClose, snapshot, loading, error, onRefresh, onExport }) {
  const link = sheetLink(snapshot?.source);
  return <Modal title="Your Google Sheet connection" subtitle="Live reads through the app’s server connection." onClose={onClose}><div className="view-stack">
    <div className="connection-status"><span className="connection-icon"><Link2 size={28} /></span><div><h3>{loading ? 'Reading the Sheet…' : error ? 'The latest read failed' : snapshot ? 'Google Sheet connected' : 'Connection not ready'}</h3><p className="text-muted">{snapshot ? `${snapshot.plots.length} plot records in the last successful read.` : 'Records appear after the first successful read.'}</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="key-value"><span>Source tab</span><strong>{snapshot?.source.sheetName || 'Plot Master'}</strong></div>
    <div className="key-value"><span>Last successful read</span><strong>{readTime(snapshot?.loadedAt)}</strong></div>
    {snapshot?.source.spreadsheetId && <div className="note-card"><h3>Connected spreadsheet</h3><p style={{ overflowWrap: 'anywhere' }}>{snapshot.source.spreadsheetId}</p>{link && <a href={link} target="_blank" rel="noopener noreferrer">Open Google Sheet <ExternalLink size={14} aria-hidden="true" /></a>}</div>}
    <div className="note-card"><h3>Read-only connection</h3><p>Payment, plot, note and document changes will be enabled after the backend upgrade. This release reads the Sheet and exports reports.</p></div>
    <div className="export-options"><Button icon={RefreshCw} onClick={onRefresh} disabled={loading}>{loading ? 'Reading…' : 'Refresh from Sheet'}</Button>{snapshot && <Button icon={Download} onClick={onExport}>Export current ledger</Button>}</div>
  </div></Modal>;
}

function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [activeTab, setActiveTab] = useState('schedules');
  const [detailId, setDetailId] = useState(null);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [load, setLoad] = useState({ loading: true, error: '', snapshot: null });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
    setLoad(previous => ({ ...previous, loading: true, error: '' }));
    async function readSheet() {
      try {
        const response = await fetch('/api/plots', { method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        let payload;
        try { payload = await response.json(); } catch { throw new Error(`The Sheet service returned an unreadable response (HTTP ${response.status}). Please retry.`); }
        if (!response.ok || payload?.ok !== true) throw new Error(typeof payload?.error === 'string' ? payload.error : `The Sheet could not be read (HTTP ${response.status}).`);
        if (!Array.isArray(payload.plots) || !payload.plots.every(plot => plot && plot.id && plot.client && plot.financials && Array.isArray(plot.financials.paymentHistory)) || !payload.source?.spreadsheetId || payload.source.readOnly !== true || !payload.loadedAt || Number.isNaN(Date.parse(payload.loadedAt))) throw new Error('The Sheet service returned an unexpected data format. Records have not been replaced.');
        if (active) setLoad({ loading: false, error: '', snapshot: { plots: payload.plots, loadedAt: payload.loadedAt, source: payload.source, warnings: Array.isArray(payload.warnings) ? payload.warnings : [] } });
      } catch (error) {
        if (!active || (error.name === 'AbortError' && !timedOut)) return;
        const message = timedOut ? 'The Sheet read timed out. Please retry.' : error instanceof Error ? error.message : 'The Sheet could not be read. Please retry.';
        setLoad(previous => ({ ...previous, loading: false, error: message }));
      } finally { clearTimeout(timeout); }
    }
    readSheet();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [refresh]);
  const snapshot = load.snapshot;
  const plots = snapshot?.plots || [];
  const totals = portfolioTotals(plots);
  const detail = plots.find(plot => plot.id === detailId);
  const refreshData = () => setRefresh(value => value + 1);
  const navigate = tab => { setActiveTab(tab); setDetailId(null); };
  const exportLedger = () => {
    if (!snapshot) return;
    const rows = [['Plot no', 'Owner', 'City', 'Area sq.m', 'Area sq.ft', 'Rate per sq.ft', 'Contract value', 'Expected cheque', 'Expected cash', 'Received cheque', 'Received cash', 'Total received', 'Cheque balance', 'Cash balance', 'Total balance', 'Notes', 'Source read at'], ...plots.map(plot => { const totals = plotTotals(plot); return [plot.plotNo, plot.client.name, plot.client.city, plot.areaSqM, plot.areaSqFt, plot.financials.ratePerSqFt, totals.value, totals.expectedCheque, totals.expectedCash, totals.cheque, totals.cash, totals.received, totals.chequeBalance, totals.cashBalance, totals.balance, plot.client.notes, snapshot.loadedAt]; })];
    const csv = rows.map(row => row.map(value => { const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value ?? ''); return `"${text.replaceAll('"', '""')}"`; }).join(',')).join('\r\n');
    downloadFile(`nisarg-villas-ledger-${localDate()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
  };
  const financialView = !['enquiries', 'expenditure'].includes(activeTab);
  const connectionLabel = load.loading ? 'Reading Sheet…' : load.error ? snapshot ? 'Last read shown' : 'Connection issue' : snapshot ? 'Sheet connected' : 'Not connected';
  return <div className="nv-app">
    <aside className="sidebar"><div className="brand"><div className="brand-mark">N<span>V</span></div><div><span className="brand-name">NISARG VILLAS</span><span className="brand-caption">LAND & PAYMENTS</span></div></div><div className="workspace-pill"><span className="workspace-dot" /><span>Nisarg Villas · Plot Master</span></div><div className="nav-section-label">WORKSPACE</div><nav className="nav-items" aria-label="Main navigation">{NAVIGATION.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`nav-item ${activeTab === id ? 'active' : ''}`} aria-label={label} aria-current={activeTab === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={19} /><span className="nav-label">{label}</span>{snapshot && id === 'plots' && <span className="nav-count">{plots.length}</span>}{snapshot && id === 'schedules' && <span className="nav-count">{totals.clientCount}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="connection-card"><div><ShieldCheck size={18} /><span>Read-only workspace</span></div><p>Google Sheets is the source of records.</p><button type="button" onClick={() => setConnectionOpen(true)}>View data connection</button></div><button type="button" className="nav-item" aria-label="Settings and data connection" onClick={() => setConnectionOpen(true)}><Settings2 size={18} /><span className="nav-label">Settings & data</span></button><div className="sidebar-source">Nisarg Villas<br /><span>Project management workspace</span></div></div></aside>
    <div className="app-main"><header className="topbar"><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{NAVIGATION.find(item => item.id === activeTab).label}</strong></div><div className="topbar-actions"><span className="local-status"><ShieldCheck size={15} />Read-only</span><button type="button" className="connection-pill" onClick={() => setConnectionOpen(true)}><Link2 size={15} /><span>{connectionLabel}</span></button></div></header><main className="page-content"><div className="page-heading"><div><span className="eyebrow">NISARG VILLAS</span><h1>{HEADINGS[activeTab][0]}</h1><p>{HEADINGS[activeTab][1]}</p></div><div className="heading-actions"><Button icon={RefreshCw} onClick={refreshData} disabled={load.loading}>{load.loading ? 'Reading…' : 'Refresh'}</Button>{activeTab === 'reports' && snapshot && <Button icon={Printer} onClick={() => window.print()}>Print report</Button>}</div></div>
      <div className="notice-strip"><ShieldCheck size={18} /><span>Read-only: payment, plot, note and document changes are unavailable until the backend upgrade is complete.</span></div>
      {load.error && <div className="note-card" role="alert"><h3>{snapshot ? 'Refresh failed — showing the last successful read' : 'Google Sheet could not be loaded'}</h3><p>{load.error}</p>{snapshot && <p>Records below were read on {readTime(snapshot.loadedAt)}.</p>}<Button icon={RefreshCw} onClick={refreshData} disabled={load.loading}>{load.loading ? 'Retrying…' : 'Retry connection'}</Button></div>}
      {load.loading && <p className="subtle" role="status" aria-live="polite">{snapshot ? `Refreshing… Current records were read on ${readTime(snapshot.loadedAt)}.` : 'Reading records from Google Sheets…'}</p>}
      {financialView && !snapshot && !load.loading && <section className="panel"><EmptyState icon={CircleAlert} title="No live records available" description="A successful Sheet read is required to show balances and reports. No sample records are substituted." /></section>}
      {financialView && snapshot && <>
        {activeTab === 'schedules' && <ClientSchedules plots={plots} onOpenPlot={setDetailId} onExport={exportLedger} />}
        {activeTab === 'overview' && <Overview plots={plots} onOpenPlot={setDetailId} onNavigate={navigate} />}
        {activeTab === 'plots' && <PlotDirectory plots={plots} onOpenPlot={setDetailId} />}
        {activeTab === 'reports' && <Reports plots={plots} onOpenPlot={setDetailId} onExport={exportLedger} />}
        {snapshot.warnings.length > 0 && <details className="note-card"><summary>Source data notes ({snapshot.warnings.length})</summary><ul>{snapshot.warnings.map((warning, index) => <li key={index}>{typeof warning === 'string' ? warning : warning?.message || 'A source record needs review.'}</li>)}</ul></details>}
      </>}
      {activeTab === 'enquiries' && <Enquiries />}
      {activeTab === 'expenditure' && <Expenditure />}
      <footer className="page-footer"><span>Source: Google Sheets · Plot Master</span><span>{snapshot ? `Last successful read: ${readTime(snapshot.loadedAt)}` : 'Awaiting the first successful read'}</span></footer>
    </main></div>
    {detail && <PlotDetail key={detail.id} plot={detail} onClose={() => setDetailId(null)} />}
    {connectionOpen && <ConnectionDialog onClose={() => setConnectionOpen(false)} snapshot={snapshot} loading={load.loading} error={load.error} onRefresh={refreshData} onExport={exportLedger} />}
  </div>;
}
