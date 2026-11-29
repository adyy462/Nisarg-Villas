import React, { useMemo, useState } from 'react';
import {
  Search, LayoutGrid, List, UsersRound, Receipt, Wallet,
  Landmark, Banknote, FileText, Download, MapPinned,
  CheckCircle2, CircleDollarSign
} from 'lucide-react';
import { Button, StatusBadge, Money, EmptyState } from './shared.jsx';
import { currency, plotTotals, portfolioTotals, dateLabel, statusClass } from './model.js';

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
    .filter(payment => payment.date)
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
        <div className="panel-header"><div><h2>Collection progress</h2><p className="text-muted">Amounts recorded in the Plot Master tab.</p></div><span className="chip">Read-only totals</span></div>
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
        <div className="panel-header"><div><h2>Payment history</h2><p className="text-muted">Individual entries only when stored in the Sheet.</p></div></div>
        {!recentPayments.length ? <EmptyState icon={Receipt} title={totals.payments.length ? 'No dated entries supplied' : 'Itemized history unavailable'} description={totals.payments.length ? 'The supplied itemized entries have no recorded dates. Open a plot to review those entries.' : 'Payment dates and itemized history are not stored in the Sheet. Collection totals use the recorded cheque and cash amounts.'} /> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Date / plot</th><th>Payment</th><th className="number">Amount</th></tr></thead><tbody>{recentPayments.map(payment => <tr key={`${payment.plotId}-${payment.id}`}><td><button type="button" className="text-button" onClick={() => onOpenPlot(payment.plotId)}>Plot {payment.plotNo}</button><span className="cell-secondary">{dateLabel(payment)}</span></td><td>{payment.mode === 'Cheque' ? 'Cheque / bank' : 'Cash'}<span className="cell-secondary">{Number(payment.amount) < 0 ? 'Reversal / adjustment' : payment.reference || 'Receipt'}</span></td><td className={`number ${Number(payment.amount) < 0 ? 'negative' : ''}`}><Money value={Number(payment.amount)} /></td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Largest outstanding balances</h2><p className="text-muted">A useful place to start your follow-ups.</p></div></div>
        {outstandingPlots.length ? <div className="balance-list">{outstandingPlots.map(({ plot, totals: t }) => <button type="button" className="balance-row" key={plot.id} onClick={() => onOpenPlot(plot.id)}><span className="plot-index">{plot.plotNo}</span><span className="balance-owner"><strong>{plot.client.name}</strong><span className="cell-secondary">Plot {plot.plotNo} · {plot.client.city || 'City not supplied'}</span></span><Money value={t.balance} compact /></button>)}</div> : <EmptyState icon={CheckCircle2} title="No outstanding balances recorded" description="The current Sheet response has no positive primary sale balances." />}
        <div className="panel-footer"><Button onClick={() => onNavigate('reports')}>View financial report</Button></div>
      </section>
    </div>
  </div>;
}

export function PlotDirectory({ plots, onOpenPlot }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All statuses');
  const [view, setView] = useState('grid');
  const filtered = useMemo(() => plots.filter(plot => {
    const query = search.trim().toLowerCase();
    return (status === 'All statuses' || plot.status === status) && (!query || `${plot.plotNo} ${allocationName(plot)} ${plot.client.city}`.toLowerCase().includes(query));
  }), [plots, search, status]);

  return <div className="view-stack">
    <div className="toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search plot number or owner…" /><div className="toolbar-actions"><select className="filter-select" value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter plots by status"><option>All statuses</option>{STATUSES.filter(status => plots.some(plot => plot.status === status)).map(status => <option key={status}>{status}</option>)}</select><div className="segmented" aria-label="Plot view"><button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={17} aria-hidden="true" /><span>Grid</span></button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={17} aria-hidden="true" /><span>List</span></button></div></div></div>
    <div className="section-heading"><span className="text-muted">Showing {filtered.length} of {plots.length} plots</span><span className="subtle">Directory view · layout positions are not to scale</span></div>
    {!filtered.length ? <div className="panel"><EmptyState icon={Search} title="No matching plots" description="Try another owner, plot number, or status." /></div> : view === 'grid' ? <div className="plot-grid">{filtered.map(plot => {
      const t = plotTotals(plot);
      return <button type="button" className={`plot-card ${statusClass(plot.status)}`} key={plot.id} onClick={() => onOpenPlot(plot.id)}><div className="plot-card-top"><span className="plot-number"><small>PLOT</small>{String(plot.plotNo).padStart(2, '0')}</span><StatusBadge status={plot.status} /></div><strong className="plot-owner">{allocationName(plot)}</strong><span className="text-muted">{plot.areaSqFt > 0 ? `${Number(plot.areaSqFt).toLocaleString('en-IN')} sq.ft` : 'Area not supplied'}</span><div className="plot-card-bottom">{t.value > 0 ? <><span className="subtle">{t.balance > 0 ? 'Outstanding' : 'Fully received'}</span><Money value={t.balance > 0 ? t.balance : t.received} compact /></> : <span className="subtle">{plot.status === 'Reserved' ? 'Reserved layout space' : 'No sale value recorded'}</span>}</div></button>;
    })}</div> : <div className="panel table-wrap"><table className="data-table"><thead><tr><th>Plot</th><th>Client / allocation</th><th>Status</th><th className="number">Area · sq.ft</th><th className="number">Contract value</th><th className="number">Outstanding</th></tr></thead><tbody>{filtered.map(plot => { const t = plotTotals(plot); return <tr key={plot.id}><td><button type="button" className="text-button" onClick={() => onOpenPlot(plot.id)}>#{plot.plotNo}</button></td><td><strong>{allocationName(plot)}</strong>{plot.client.city && <span className="cell-secondary">{plot.client.city}</span>}</td><td><StatusBadge status={plot.status} /></td><td className="number">{plot.areaSqFt > 0 ? Number(plot.areaSqFt).toLocaleString('en-IN') : '—'}</td><td className="number">{t.value > 0 ? <Money value={t.value} /> : '—'}</td><td className="number">{t.value > 0 ? <Money value={t.balance} /> : '—'}</td></tr>; })}</tbody></table></div>}
  </div>;
}

export function Enquiries() {
  return <section className="panel"><div className="panel-header"><div><h2>Buyer enquiries</h2><p className="text-muted">Integration pending</p></div><UsersRound size={21} aria-hidden="true" /></div><EmptyState icon={UsersRound} title="Enquiries connection pending" description="The enquiries tab exists in your spreadsheet. This release does not read or edit that tab; its integration is pending the backend upgrade." /></section>;
}

export function Expenditure() {
  return <section className="panel"><div className="panel-header"><div><h2>Project expenditure</h2><p className="text-muted">Separate connection · integration pending</p></div><Receipt size={21} aria-hidden="true" /></div><EmptyState icon={Receipt} title="Expenditure connection requires sign-in" description="The existing expenditure service uses a separate connection that currently requires sign-in. Its integration is pending; expenditure records and totals are not available in this release." /></section>;
}

export function Reports({ plots, onOpenPlot, onExport }) {
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const totals = useMemo(() => portfolioTotals(plots), [plots]);
  const rows = plots.map(plot => ({ plot, totals: plotTotals(plot) })).filter(({ totals: t }) => t.value > 0 && (!onlyOutstanding || t.balance > 0));
  return <div className="view-stack">
    <div className="report-intro"><div><span className="eyebrow">PRIMARY SALES</span><h2>Financial position</h2><p className="text-muted">Resale, payout and cross-project ledgers remain separate from these totals.</p></div><Button icon={Download} onClick={onExport}>Export ledger CSV</Button></div>
    <div className="summary-grid three"><Stat label="Contract value" value={<Money value={totals.value} />} detail={`${totals.financialCount} sale records`} icon={FileText} /><Stat label="Total received" value={<Money value={totals.received} />} detail={`${totals.percent.toFixed(1)}% of contract value`} icon={Wallet} tone="stat-received" /><Stat label="Total outstanding" value={<Money value={totals.balance} />} detail="Contract value less receipts" icon={CircleDollarSign} /></div>
    <section className="panel"><div className="panel-header"><div><h2>Payment mode reconciliation</h2><p className="text-muted">Agreed amounts compared with recorded receipt totals.</p></div></div><div className="table-wrap"><table className="data-table reconciliation-table"><thead><tr><th>Payment mode</th><th className="number">Expected</th><th className="number">Received</th><th className="number">Outstanding</th></tr></thead><tbody><tr><td><span className="inline-icon"><Landmark size={18} aria-hidden="true" />Cheque / bank</span></td><td className="number"><Money value={totals.expectedCheque} /></td><td className="number"><Money value={totals.cheque} /></td><td className="number"><Money value={totals.chequeBalance} /></td></tr><tr><td><span className="inline-icon"><Banknote size={18} aria-hidden="true" />Cash</span></td><td className="number"><Money value={totals.expectedCash} /></td><td className="number"><Money value={totals.cash} /></td><td className="number"><Money value={totals.cashBalance} /></td></tr></tbody><tfoot><tr><th>Total</th><th className="number"><Money value={totals.expectedCash + totals.expectedCheque} /></th><th className="number"><Money value={totals.received} /></th><th className="number"><Money value={totals.chequeBalance + totals.cashBalance} /></th></tr></tfoot></table></div></section>
    <section className="panel"><div className="panel-header"><div><h2>Plot-wise balances</h2><p className="text-muted">{rows.length} {rows.length === 1 ? 'sale record' : 'sale records'}</p></div><div className="segmented"><button type="button" aria-pressed={!onlyOutstanding} onClick={() => setOnlyOutstanding(false)}>All sales</button><button type="button" aria-pressed={onlyOutstanding} onClick={() => setOnlyOutstanding(true)}>Outstanding</button></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Plot / buyer</th><th className="number">Contract value</th><th className="number">Received</th><th className="number">Outstanding</th><th>Payment position</th></tr></thead><tbody>{rows.map(({ plot, totals: t }) => <tr key={plot.id}><td><button type="button" className="text-button" onClick={() => onOpenPlot(plot.id)}>Plot {plot.plotNo}</button><span className="cell-secondary">{plot.client.name}</span></td><td className="number"><Money value={t.value} /></td><td className="number"><Money value={t.received} /></td><td className={`number ${t.balance > 0 ? '' : 'positive'}`}><Money value={t.balance} /></td><td><span className={`status-badge ${t.balance <= 0 ? 'settled' : 'outstanding'}`}>{t.balance < 0 ? 'Credit balance' : t.balance === 0 ? 'Settled' : 'In progress'}</span></td></tr>)}</tbody></table></div></section>
  </div>;
}
