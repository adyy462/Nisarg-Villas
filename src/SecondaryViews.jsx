import React, { useMemo, useState } from 'react';
import {
  Search, LayoutGrid, List, Receipt, Wallet, Plus, Printer,
  Landmark, Banknote, FileText, Download, MapPinned,
  CheckCircle2, CircleDollarSign
} from 'lucide-react';
import { Button, StatusBadge, Money, EmptyState } from './shared.jsx';
import { currency, plotTotals, portfolioTotals, dateLabel, localDate, statusClass } from './model.js';
import { downloadCsv, printReport } from './OperationsViews.jsx';
export { Enquiries, Expenditure } from './OperationsViews.jsx';

const STATUSES = ['Not recorded', 'Available', 'On Hold', 'Booked', 'Sold', 'Reserved', 'Under Construction'];

function Stat({ label, value, detail, icon: Icon, tone = '' }) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-label"><span>{label}</span>{Icon && <Icon size={18} aria-hidden="true" />}</div>
      <div className="stat-value">{value}</div>
      {detail && <div className="stat-detail">{detail}</div>}
    </div>
  );
}

function SearchInput({ value, onChange, placeholder, label }) {
  return <label className="search-field"><Search size={18} aria-hidden="true" /><input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label || placeholder} /></label>;
}

function allocationName(plot) {
  return plot.client.name || 'Owner not recorded';
}

export function Overview({ plots, onOpenPlot, onNavigate }) {
  const totals = useMemo(() => portfolioTotals(plots), [plots]);
  const recentPayments = useMemo(() => plots.flatMap(plot => (plot.financials.paymentHistory || []).map(payment => ({ ...payment, plotId: plot.id, plotNo: plot.plotNo, name: plot.client.name })))
    .filter(payment => payment.date && payment.status !== 'void' && (!payment.ledger || payment.ledger === 'primary'))
    .sort((a, b) => b.date.localeCompare(a.date) || a.plotNo - b.plotNo)
    .slice(0, 6), [plots]);
  const outstandingPlots = useMemo(() => plots.map(plot => ({ plot, totals: plotTotals(plot) })).filter(x => x.totals.balance > 0).sort((a, b) => b.totals.balance - a.totals.balance).slice(0, 4), [plots]);

  return <div className="view-stack">
    <div className="summary-grid">
      <Stat label="Contract value" value={<Money value={totals.value} compact />} detail={`${totals.financialCount} primary sale records`} icon={FileText} />
      <Stat label="Received" value={<Money value={totals.received} compact />} detail={`${totals.percent.toFixed(1)}% collected`} icon={Wallet} tone="stat-received" />
      <Stat label="Outstanding" value={<Money value={totals.balance} compact />} detail="Across primary sales" icon={CircleDollarSign} />
      <Stat label="Your portfolio" value={`${plots.length} plots`} detail={`${totals.clientCount} buyers with sale records`} icon={MapPinned} />
    </div>

    <div className="nv-grid two overview-top-grid">
      <section className="panel">
        <div className="panel-header"><div><h2>Collection progress</h2><p className="text-muted">Opening balances plus active primary receipts.</p></div><span className="chip">Primary sales</span></div>
        <div className="collection-summary"><span className="collection-value">{totals.percent.toFixed(1)}<small>%</small></span><div><strong><Money value={totals.received} /></strong><p className="text-muted">received of {currency(totals.value)}</p></div></div>
        <div className="progress-track collection-track" role="progressbar" aria-label="Primary sales collected" aria-valuenow={Math.max(0, Math.min(100, totals.percent))} aria-valuemin={0} aria-valuemax={100}><div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, totals.percent))}%` }} /></div>
        <div className="collection-split"><div><Landmark size={18} aria-hidden="true" /><span className="text-muted">Cheque / bank</span><strong><Money value={totals.cheque} compact /></strong></div><div><Banknote size={18} aria-hidden="true" /><span className="text-muted">Cash</span><strong><Money value={totals.cash} compact /></strong></div></div>
        <div className="panel-footer"><Button onClick={() => onNavigate('schedules')}>View client schedules</Button></div>
      </section>

      <section className="panel">
        <div className="panel-header"><div><h2>Recorded plot status</h2><p className="text-muted">{plots.length} records from the connected Sheet. Ownership status is not inferred from payments.</p></div><MapPinned size={21} aria-hidden="true" /></div>
        <div className="status-summary">{STATUSES.filter(status => totals.counts[status] > 0).map(status => <div className="list-row" key={status}><StatusBadge status={status} /><strong>{totals.counts[status] || 0}<span className="subtle"> plots</span></strong></div>)}</div>
        <div className="panel-footer"><Button onClick={() => onNavigate('plots')}>Open plot directory</Button></div>
      </section>
    </div>

    <div className="nv-grid two overview-bottom-grid">
      <section className="panel">
        <div className="panel-header"><div><h2>Recent primary receipts</h2><p className="text-muted">Active dated entries. Historical opening balances remain undated.</p></div></div>
        {!recentPayments.length ? <EmptyState icon={Receipt} title="No dated receipts recorded yet" description="Existing receipt totals remain in the opening balances. New primary payments will appear here after they are saved." /> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Date / plot</th><th>Payment</th><th className="number">Amount</th></tr></thead><tbody>{recentPayments.map(payment => <tr key={`${payment.plotId}-${payment.id}`}><td><button type="button" className="text-button" onClick={() => onOpenPlot(payment.plotId)}>Plot {payment.plotNo}</button><span className="cell-secondary">{dateLabel(payment)}</span></td><td>{payment.mode === 'Cheque' ? 'Cheque / bank' : 'Cash'}<span className="cell-secondary">{Number(payment.amount) < 0 ? 'Reversal / adjustment' : payment.reference || 'Receipt'}</span></td><td className={`number ${Number(payment.amount) < 0 ? 'negative' : ''}`}><Money value={Number(payment.amount)} /></td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Largest outstanding balances</h2><p className="text-muted">A useful place to start your follow-ups.</p></div></div>
        {outstandingPlots.length ? <div className="balance-list">{outstandingPlots.map(({ plot, totals: t }) => <button type="button" className="balance-row" key={plot.id} onClick={() => onOpenPlot(plot.id)}><span className="plot-index">{plot.plotNo}</span><span className="balance-owner"><strong>{plot.client.name}</strong><span className="cell-secondary">Plot {plot.plotNo} · {plot.client.city || 'City not supplied'}</span></span><Money value={t.balance} compact /></button>)}</div> : <EmptyState icon={CheckCircle2} title="No outstanding balances recorded" description="The current Sheet response has no positive primary sale balances." />}
        <div className="panel-footer"><Button onClick={() => onNavigate('reports')}>View financial report</Button></div>
      </section>
    </div>
  </div>;
}

export function PlotDirectory({ plots, onOpenPlot, onCreatePlot }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All statuses');
  const [view, setView] = useState('grid');
  const filtered = useMemo(() => plots.filter(plot => {
    const query = search.trim().toLowerCase();
    return (status === 'All statuses' || plot.status === status) && (!query || `${plot.plotNo} ${allocationName(plot)} ${plot.client.city}`.toLowerCase().includes(query));
  }), [plots, search, status]);

  return <div className="view-stack">
    <div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search plot number or owner…" /><div className="toolbar-actions"><select className="filter-select" value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter plots by status"><option>All statuses</option>{STATUSES.filter(status => plots.some(plot => plot.status === status)).map(status => <option key={status}>{status}</option>)}</select><div className="segmented" aria-label="Plot view"><button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={17} aria-hidden="true" /><span>Grid</span></button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={17} aria-hidden="true" /><span>List</span></button></div>{onCreatePlot && <Button variant="primary" icon={Plus} onClick={onCreatePlot}>Add plot</Button>}</div></div>
    <div className="section-heading"><span className="text-muted">Showing {filtered.length} of {plots.length} plots</span><span className="subtle">Directory view · layout positions are not to scale</span></div>
    {!filtered.length ? <div className="panel"><EmptyState icon={Search} title="No matching plots" description="Try another owner, plot number, or status." /></div> : view === 'grid' ? <div className="plot-grid">{filtered.map(plot => {
      const t = plotTotals(plot);
      return <button type="button" className={`plot-card ${statusClass(plot.status)} ${plot.archived ? 'ops-archived-card' : ''}`} key={plot.id} onClick={() => onOpenPlot(plot.id)}><div className="plot-card-top"><span className="plot-number"><small>PLOT</small>{String(plot.plotNo).padStart(2, '0')}</span><div><StatusBadge status={plot.status} />{plot.archived && <span className="ops-secondary-badge">Archived</span>}</div></div><strong className="plot-owner">{allocationName(plot)}</strong><span className="text-muted">{plot.areaSqFt > 0 ? `${Number(plot.areaSqFt).toLocaleString('en-IN')} sq.ft` : 'Area not supplied'}</span><div className="plot-card-bottom">{t.value > 0 ? <><span className="subtle">{t.balance > 0 ? 'Outstanding' : 'Fully received'}</span><Money value={t.balance > 0 ? t.balance : t.received} compact /></> : <span className="subtle">{plot.status === 'Reserved' ? 'Reserved layout space' : 'No sale value recorded'}</span>}</div></button>;
    })}</div> : <div className="panel table-wrap"><table className="data-table"><thead><tr><th>Plot</th><th>Client / allocation</th><th>Status</th><th className="number">Area · sq.ft</th><th className="number">Contract value</th><th className="number">Outstanding</th></tr></thead><tbody>{filtered.map(plot => { const t = plotTotals(plot); return <tr key={plot.id}><td><button type="button" className="text-button" onClick={() => onOpenPlot(plot.id)}>#{plot.plotNo}</button></td><td><strong>{allocationName(plot)}</strong>{plot.client.city && <span className="cell-secondary">{plot.client.city}</span>}</td><td><StatusBadge status={plot.status} />{plot.archived && <span className="ops-secondary-badge">Archived</span>}</td><td className="number">{plot.areaSqFt > 0 ? Number(plot.areaSqFt).toLocaleString('en-IN') : '—'}</td><td className="number">{t.value > 0 ? <Money value={t.value} /> : '—'}</td><td className="number">{t.value > 0 ? <Money value={t.balance} /> : '—'}</td></tr>; })}</tbody></table></div>}
  </div>;
}

const LEDGERS = { primary: 'Primary receipts', resale: 'Resale receipts', payoutPrimary: 'Primary payouts', payoutSecondary: 'Secondary payouts' };
const sumAmounts = rows => rows.reduce((sum, row) => sum + Math.round(Number(row.amount || 0) * 100), 0) / 100;

function transactionRows(plots) {
  return plots.flatMap(plot => [
    ['primary', plot.financials?.paymentHistory || []],
    ['resale', plot.resaleData?.transactions || []],
    ['payoutPrimary', plot.payoutSubLedger?.primaryEntries || []],
    ['payoutSecondary', plot.payoutSubLedger?.secondaryEntries || []],
  ].flatMap(([ledger, payments]) => payments.map(payment => ({ ...payment, ledger, plotId: plot.id, plotNo: plot.plotNo, clientName: plot.client?.name || '', archived: Boolean(plot.archived) }))));
}

export function Reports({ plots, onOpenPlot, onExport }) {
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const [ledger, setLedger] = useState('primary');
  const [mode, setMode] = useState('All modes');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);
  const [printError, setPrintError] = useState('');
  const totals = useMemo(() => portfolioTotals(plots), [plots]);
  const allTransactions = useMemo(() => transactionRows(plots), [plots]);
  const rows = plots.map(plot => ({ plot, totals: plotTotals(plot) })).filter(({ totals: t }) => t.value > 0 && (!onlyOutstanding || t.balance > 0));
  const selectedTransactions = useMemo(() => allTransactions.filter(payment => {
    if (ledger !== 'all' && payment.ledger !== ledger) return false;
    if (mode !== 'All modes' && payment.mode !== mode) return false;
    if (!includeVoided && payment.status === 'void') return false;
    if (from && payment.date < from) return false;
    if (to && payment.date > to) return false;
    const query = search.trim().toLowerCase();
    return !query || `${payment.plotNo} ${payment.clientName} ${payment.reference} ${payment.note}`.toLowerCase().includes(query);
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(a.plotNo) - Number(b.plotNo)), [allTransactions, ledger, mode, includeVoided, from, to, search]);
  const primaryActive = allTransactions.filter(payment => payment.ledger === 'primary' && payment.status !== 'void');
  const hasOpeningBalances = plots.every(plot => Object.hasOwn(plot.financials || {}, 'openingReceivedCheque') && Object.hasOwn(plot.financials || {}, 'openingReceivedCash'));
  const openingCheque = plots.reduce((sum, plot) => sum + Math.round(Number(plot.financials?.openingReceivedCheque || 0) * 100), 0) / 100;
  const openingCash = plots.reduce((sum, plot) => sum + Math.round(Number(plot.financials?.openingReceivedCash || 0) * 100), 0) / 100;
  const selectedTotals = Object.entries(LEDGERS).filter(([key]) => ledger === 'all' || ledger === key).map(([key, label]) => ({ key, label, amount: sumAmounts(selectedTransactions.filter(payment => payment.ledger === key && payment.status !== 'void')) }));
  const dateError = from && to && from > to ? 'The start date must be on or before the end date.' : '';
  const today = localDate();

  function tryPrint(action) { try { action(); setPrintError(''); } catch (failure) { setPrintError(failure.message); } }
  function exportTransactions() {
    downloadCsv(`nisarg-transactions-${today}.csv`, ['ID', 'Plot', 'Buyer', 'Ledger', 'Date', 'Mode', 'Amount (₹)', 'Reference', 'Note', 'Status', 'Plot archived'], selectedTransactions.map(payment => [payment.id, payment.plotNo, payment.clientName, LEDGERS[payment.ledger], payment.date, payment.mode, Number(payment.amount), payment.reference || '', payment.note || '', payment.status === 'void' ? 'Voided' : 'Active', payment.archived ? 'Yes' : 'No']));
  }
  function printTransactions() {
    printReport({ title: 'Itemized transaction report', subtitle: `${ledger === 'all' ? 'All ledgers, shown separately' : LEDGERS[ledger]} · ${from || 'Beginning'} to ${to || 'Latest'} · Printed ${dateLabel({ date: today })}`, columns: ['Date', 'Plot / buyer', 'Ledger', 'Mode', 'Amount', 'Reference / note', 'Status'], rows: selectedTransactions.map(payment => [dateLabel(payment), `Plot ${payment.plotNo}\n${payment.clientName}`, LEDGERS[payment.ledger], payment.mode, currency(payment.amount), [payment.reference, payment.note].filter(Boolean).join('\n'), payment.status === 'void' ? 'Voided' : 'Active']), footer: `Active selected entries: ${selectedTotals.map(item => `${item.label} ${currency(item.amount)}`).join('; ')}. Historical opening balances are undated and excluded from this itemized report. Resale and payouts remain separate from primary buyer receipts.` });
  }
  function printBalances() {
    printReport({ title: 'Primary sales — financial position', subtitle: `${rows.length} ${onlyOutstanding ? 'outstanding' : 'sale'} records · Printed ${dateLabel({ date: today })}`, columns: ['Plot', 'Buyer', 'Contract value', 'Cheque received', 'Cash received', 'Total received', 'Outstanding'], rows: rows.map(({ plot, totals: t }) => [plot.plotNo, plot.client.name, currency(t.value), currency(t.cheque), currency(t.cash), currency(t.received), currency(t.balance)]), footer: 'Receipt totals include undated opening balances and active primary receipt entries. Resale, payout, cross-project and project cash-flow ledgers are separate. This report follows the current plot selection and balance filter.' });
  }

  return <div className="view-stack ops-view">
    <div className="report-intro"><div><span className="eyebrow">PRIMARY SALES</span><h2>Financial position</h2><p className="text-muted">Resale, payout, cross-project and cash-flow ledgers remain separate from these totals.</p></div><div className="ops-actions"><Button icon={Printer} onClick={() => tryPrint(printBalances)}>Print balances</Button><Button icon={Download} onClick={onExport}>Export balances CSV</Button></div></div>
    {printError && <div className="form-error" role="alert">{printError}</div>}
    <div className="summary-grid three"><Stat label="Contract value" value={<Money value={totals.value} />} detail={`${totals.financialCount} sale records`} icon={FileText} /><Stat label="Total received" value={<Money value={totals.received} />} detail={`${totals.percent.toFixed(1)}% of contract value`} icon={Wallet} tone="stat-received" /><Stat label="Total outstanding" value={<Money value={totals.balance} />} detail="Contract value less receipts" icon={CircleDollarSign} /></div>
    <section className="panel"><div className="panel-header"><div><h2>Payment mode reconciliation</h2><p className="text-muted">Agreed amounts compared with opening balances and active primary receipts.</p></div></div><div className="table-wrap"><table className="data-table reconciliation-table"><thead><tr><th>Payment mode</th><th className="number">Expected</th><th className="number">Received</th><th className="number">Outstanding</th></tr></thead><tbody><tr><td><span className="inline-icon"><Landmark size={18} aria-hidden="true" />Cheque / bank</span></td><td className="number"><Money value={totals.expectedCheque} /></td><td className="number"><Money value={totals.cheque} /></td><td className="number"><Money value={totals.chequeBalance} /></td></tr><tr><td><span className="inline-icon"><Banknote size={18} aria-hidden="true" />Cash</span></td><td className="number"><Money value={totals.expectedCash} /></td><td className="number"><Money value={totals.cash} /></td><td className="number"><Money value={totals.cashBalance} /></td></tr></tbody><tfoot><tr><th>Total</th><th className="number"><Money value={totals.expectedCash + totals.expectedCheque} /></th><th className="number"><Money value={totals.received} /></th><th className="number"><Money value={totals.chequeBalance + totals.cashBalance} /></th></tr></tfoot></table></div><p className="ops-receipt-basis">{hasOpeningBalances ? <>Undated opening receipts: cheque <Money value={openingCheque} /> + cash <Money value={openingCash} />. Active itemized primary entries: <Money value={sumAmounts(primaryActive)} />. Both are already included in total received.</> : <>The connected records have not supplied a complete opening-balance breakdown. The recorded receipt totals remain authoritative.</>}</p></section>
    <section className="panel"><div className="panel-header"><div><h2>Plot-wise balances</h2><p className="text-muted">{rows.length} {rows.length === 1 ? 'sale record' : 'sale records'}</p></div><div className="segmented"><button type="button" aria-pressed={!onlyOutstanding} onClick={() => setOnlyOutstanding(false)}>All sales</button><button type="button" aria-pressed={onlyOutstanding} onClick={() => setOnlyOutstanding(true)}>Outstanding</button></div></div>{rows.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Plot / buyer</th><th className="number">Contract value</th><th className="number">Received</th><th className="number">Outstanding</th><th>Payment position</th></tr></thead><tbody>{rows.map(({ plot, totals: t }) => <tr key={plot.id}><td><button type="button" className="text-button" onClick={() => onOpenPlot(plot.id)}>Plot {plot.plotNo}</button><span className="cell-secondary">{plot.client.name}</span>{plot.archived && <span className="ops-secondary-badge">Archived plot</span>}</td><td className="number"><Money value={t.value} /></td><td className="number"><Money value={t.received} /></td><td className={`number ${t.balance > 0 ? '' : 'positive'}`}><Money value={t.balance} /></td><td><span className={`status-badge ${t.balance <= 0 ? 'settled' : 'outstanding'}`}>{t.balance < 0 ? 'Credit balance' : t.balance === 0 ? 'Settled' : 'In progress'}</span></td></tr>)}</tbody></table></div> : <EmptyState icon={CheckCircle2} title={onlyOutstanding ? 'No outstanding sales in this selection' : 'No primary sale records'} description="Choose another plot selection or review the plot directory." />}</section>
    <section className="panel"><div className="panel-header"><div><h2>Itemized transaction report</h2><p className="text-muted">Filter saved entries by ledger, payment mode and date. Opening balances stay undated.</p></div><div className="ops-actions"><Button icon={Download} disabled={!selectedTransactions.length || Boolean(dateError)} onClick={exportTransactions}>Export transactions</Button><Button icon={Printer} disabled={!selectedTransactions.length || Boolean(dateError)} onClick={() => tryPrint(printTransactions)}>Print transactions</Button></div></div>
      <div className="toolbar ops-toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search plot, buyer, reference or note…" /><div className="toolbar-actions"><select className="filter-select" aria-label="Filter transactions by ledger" value={ledger} onChange={event => setLedger(event.target.value)}>{Object.entries(LEDGERS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}<option value="all">All ledgers</option></select><select className="filter-select" aria-label="Filter transactions by payment mode" value={mode} onChange={event => setMode(event.target.value)}><option>All modes</option><option value="Cheque">Cheque / bank</option><option>Cash</option></select></div></div>
      <div className="ops-date-filters"><label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label><Button onClick={() => { setSearch(''); setLedger('primary'); setMode('All modes'); setFrom(''); setTo(''); setIncludeVoided(false); }}>Reset filters</Button><span className="text-muted">{selectedTransactions.length} entries shown</span></div>
      <div className="ops-filter-summary"><label className="ops-check"><input type="checkbox" checked={includeVoided} onChange={event => setIncludeVoided(event.target.checked)} />Include voided entries</label><span>Voided entries are excluded from totals.</span></div>
      {dateError && <div className="ops-inline-error" role="alert">{dateError}</div>}
      <div className="ops-ledger-totals">{selectedTotals.map(item => <div key={item.key}><span>{item.label} · active selection</span><strong><Money value={item.amount} /></strong></div>)}</div>
      {selectedTransactions.length ? <div className="table-wrap"><table className="data-table ops-ledger-table"><thead><tr><th>Date / plot</th><th>Buyer / ledger</th><th>Mode / reference</th><th>Note</th><th className="number">Amount</th></tr></thead><tbody>{selectedTransactions.map(payment => <tr key={`${payment.plotId}-${payment.ledger}-${payment.id}`} className={payment.status === 'void' ? 'ops-void-row' : ''}><td><button type="button" className="text-button" onClick={() => onOpenPlot(payment.plotId)}>Plot {payment.plotNo}</button><span className="cell-secondary">{dateLabel(payment)}</span>{payment.status === 'void' && <span className="ops-secondary-badge">Voided</span>}</td><td>{payment.clientName || 'No buyer recorded'}<span className="cell-secondary">{LEDGERS[payment.ledger]}</span></td><td>{payment.mode === 'Cheque' ? 'Cheque / bank' : 'Cash'}<span className="cell-secondary">{payment.reference || 'No reference'}</span></td><td className="ops-particulars">{payment.note || '—'}</td><td className={`number ${Number(payment.amount) < 0 ? 'negative' : ''}`}><Money value={Number(payment.amount)} /></td></tr>)}</tbody></table></div> : <EmptyState icon={Receipt} title="No itemized entries in this selection" description="Adjust the filters or open a plot to record a payment. Historical opening balances are included in the financial position above, without fabricated dates." />}
    </section>
  </div>;
}
