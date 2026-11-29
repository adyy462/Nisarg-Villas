import React, { useMemo, useRef, useState } from 'react';
import {
  Archive, ArchiveRestore, ArrowDownLeft, ArrowUpRight, CalendarClock,
  Download, FileText, Pencil, Plus, Printer, Receipt, Search,
  UsersRound, Wallet, XCircle,
} from 'lucide-react';
import { Button, EmptyState, Field, Modal, Money } from './shared.jsx';
import { currency, dateLabel, localDate, uid } from './model.js';
import './operations.css';

export const ENQUIRY_STATUSES = ['New', 'Contacted', 'Site Visit', 'Negotiation', 'Booked', 'Closed'];
export const EXPENDITURE_GROUPS = ['Development & Infra', 'Acquisition & Land', 'Government Fees', 'Marketing', 'Administrative', 'Capital & Funding', 'Other'];

const sumMoney = (rows, field) => rows.reduce((sum, row) => sum + Math.round(Number(row[field] || 0) * 100), 0) / 100;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  let text = String(value ?? '');
  if (/^[\s]*[=+@\-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function downloadCsv(filename, columns, rows) {
  const csv = [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openPrintDocument(title, body) {
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('Your browser blocked the print window. Allow pop-ups for this app and try again.');
  popup.opener = null;
  popup.document.open();
  popup.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page { size: A4; margin: 14mm; } * { box-sizing: border-box; } body { margin: 0; font: 11px/1.5 Arial, sans-serif; color: #182b20; }
    h1 { font: 27px/1.2 Georgia, serif; margin: 5px 0 8px; } h2 { font-size: 16px; margin: 22px 0 10px; } p { margin: 6px 0 14px; color: #556459; }
    .brand { letter-spacing: 2px; font-size: 10px; font-weight: bold; color: #49604e; } .meta { margin-bottom: 20px; } table { width: 100%; border-collapse: collapse; }
    th { background: #edf3ed; text-align: left; font-size: 10px; } th, td { padding: 8px 6px; border-bottom: 1px solid #d9e0d9; vertical-align: top; overflow-wrap: anywhere; }
    tr { break-inside: avoid; } thead { display: table-header-group; } .footnote { margin-top: 16px; font-size: 10px; } .blank-field { min-height: 44px; border-bottom: 1px solid #b6c3b8; padding-top: 10px; }
    .blank-field.tall { min-height: 110px; } .blank-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 13px 26px; } .blank-label { color: #536158; font-size: 11px; }
    .blank-full { grid-column: 1 / -1; } .blank-box { padding: 14px 0; border-bottom: 1px solid #b6c3b8; } .print-actions { margin: 18px 0; } button { padding: 9px 16px; cursor: pointer; }
    @media print { .print-actions { display: none; } }
    </style></head><body><div class="brand">NISARG VILLAS</div>${body}<div class="print-actions"><button onclick="window.print()">Print / Save as PDF</button></div></body></html>`);
  popup.document.close();
  popup.focus();
  setTimeout(() => popup.print(), 150);
}

export function printReport({ title, subtitle, columns, rows, footer = '' }) {
  openPrintDocument(title, `<h1>${escapeHtml(title)}</h1><p class="meta">${escapeHtml(subtitle)}</p><table><thead><tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="footnote">${escapeHtml(footer)}</p>`);
}

function printBlankEnquiry() {
  const fields = ['Enquiry date', 'Guest / buyer name', 'Phone number', 'Interested plot', 'Follow-up date', 'Handled by'];
  openPrintDocument('Buyer enquiry form', `<h1>Buyer enquiry form</h1><p>Please complete the details below. Enter this form into the enquiry register after the conversation.</p><div class="blank-grid">${fields.map(label => `<div class="blank-field"><span class="blank-label">${label}</span></div>`).join('')}<div class="blank-box blank-full"><span class="blank-label">Status</span><p>□ New &nbsp; □ Contacted &nbsp; □ Site Visit &nbsp; □ Negotiation &nbsp; □ Booked &nbsp; □ Closed</p></div><div class="blank-field tall blank-full"><span class="blank-label">Requirements / budget / preferred location</span></div><div class="blank-field tall blank-full"><span class="blank-label">Conversation notes</span></div><div class="blank-field tall blank-full"><span class="blank-label">Follow-up actions</span></div></div><p class="footnote">This blank form does not create or update an enquiry record.</p>`);
}

function SearchField({ value, onChange, label }) {
  return <label className="search-field"><Search size={18} aria-hidden="true" /><input value={value} onChange={event => onChange(event.target.value)} placeholder={label} aria-label={label} /></label>;
}

function OperationStat({ label, value, detail, icon: Icon, tone = '' }) {
  return <div className={`stat-card ${tone}`}><div className="stat-label"><span>{label}</span><Icon size={18} aria-hidden="true" /></div><div className="stat-value">{value}</div><div className="stat-detail">{detail}</div></div>;
}

function Notice({ error, onClear }) {
  if (!error) return null;
  return <div className="form-error ops-notice" role="alert"><span>{error}</span>{onClear && <button type="button" className="text-button" onClick={onClear}>Dismiss</button>}</div>;
}

function DraftReview({ stale, latestRecord, existing, fields, onReview, disabled, blocked = false }) {
  if (!stale && !blocked) return null;
  const missing = existing && !latestRecord;
  return <section className="ops-draft-review" aria-label="Review updated records"><h3>Records changed while this form was open</h3><p>Your draft has been kept. {missing ? 'The saved record is no longer available. Close this form and refresh the register.' : blocked ? 'This record has been archived or voided. Close this form and review its current status in the register.' : existing ? 'Review the current saved values below before deciding whether to keep your draft.' : 'Other records were updated. Review the workspace before continuing with this new entry.'}</p>{latestRecord && fields && <dl>{fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{String(latestRecord[key] ?? '') || '—'}</dd></div>)}</dl>}{!missing && !blocked && <Button disabled={disabled} onClick={onReview}>Reviewed — keep my draft</Button>}</section>;
}

function enquiryStatusClass(status) {
  return ({ New: 'ops-status-new', Contacted: 'ops-status-contacted', 'Site Visit': 'ops-status-visit', Negotiation: 'ops-status-negotiation', Booked: 'ops-status-booked', Closed: 'ops-status-closed' })[status] || '';
}

function followUpLabel(record, today) {
  if (!record.followUpDate) return { label: 'Not scheduled', tone: '' };
  if (record.archived || ['Booked', 'Closed'].includes(record.status)) return { label: dateLabel({ date: record.followUpDate }), tone: '' };
  if (record.followUpDate < today) return { label: `Overdue · ${dateLabel({ date: record.followUpDate })}`, tone: 'ops-overdue' };
  if (record.followUpDate === today) return { label: 'Due today', tone: 'ops-due' };
  return { label: dateLabel({ date: record.followUpDate }), tone: '' };
}

function EnquiryForm({ record, latestRecord, revision, plots, mutate, saving, onClose }) {
  const [draft, setDraft] = useState(() => ({
    id: record?.id || uid('enquiry'), date: record?.date || localDate(),
    name: record?.name || '', phone: record?.phone || '', interestedPlot: String(record?.interestedPlot || ''),
    requirements: record?.requirements || '', status: record?.status || 'New',
    followUpDate: record?.followUpDate || '', notes: record?.notes || '',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [baseRevision, setBaseRevision] = useState(revision);
  const inFlight = useRef(false);
  const locked = Boolean(saving || busy);
  const stale = Boolean(revision && revision !== baseRevision);
  const blocked = Boolean(record && (!latestRecord || latestRecord.archived));
  const update = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  const close = () => { if (!inFlight.current) onClose(); };

  async function save(event) {
    event.preventDefault();
    if (locked || inFlight.current) return;
    if (stale || blocked) { setError('Review the updated record before saving this draft.'); return; }
    if (!draft.name.trim()) { setError('Enter the buyer’s name.'); return; }
    const interestedPlot = draft.interestedPlot.trim();
    if (interestedPlot && (interestedPlot.length > 30 || !/^\d+$/.test(interestedPlot) || !Number.isSafeInteger(Number(interestedPlot)) || Number(interestedPlot) <= 0)) { setError('Choose one positive plot number, or leave the plot blank. Put other plot preferences in Requirements.'); return; }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('enquiry.save', { ...draft, name: draft.name.trim(), phone: draft.phone.trim(), interestedPlot, requirements: draft.requirements.trim(), notes: draft.notes.trim() });
      onClose();
    } catch (failure) {
      setError(failure?.message || 'The enquiry could not be saved. Your entered details are still here.');
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Modal title={record ? 'Edit enquiry' : 'New buyer enquiry'} subtitle="Save the conversation and the next follow-up in one place." onClose={close} wide>
    <form onSubmit={save}>
      <Notice error={error} />
      <DraftReview stale={stale} blocked={blocked} latestRecord={latestRecord} existing={Boolean(record)} fields={['name', 'phone', 'date', 'interestedPlot', 'requirements', 'status', 'followUpDate', 'notes'].map(key => [key, ({ interestedPlot: 'Interested plot', followUpDate: 'Follow-up date' })[key] || key])} disabled={locked} onReview={() => { setBaseRevision(revision); setError(''); }} />
      <fieldset className="ops-fieldset" disabled={locked}>
        <div className="form-grid">
          <Field label="Buyer name"><input required autoFocus maxLength={160} value={draft.name} onChange={event => update('name', event.target.value)} autoComplete="name" /></Field>
          <Field label="Phone number"><input type="tel" maxLength={40} value={draft.phone} onChange={event => update('phone', event.target.value)} autoComplete="tel" /></Field>
          <Field label="Enquiry date"><input required type="date" value={draft.date} onChange={event => update('date', event.target.value)} /></Field>
          <Field label="Interested plot" hint="Choose one positive plot number, or leave blank. Put other plot preferences in Requirements."><input list="enquiry-plot-options" inputMode="numeric" pattern="[0-9]*" maxLength={30} value={draft.interestedPlot} onChange={event => update('interestedPlot', event.target.value)} /><datalist id="enquiry-plot-options">{plots.map(plot => <option value={String(plot.plotNo)} key={plot.id}>Plot {plot.plotNo}{plot.archived ? ' · archived' : ''}</option>)}</datalist></Field>
          <Field label="Status"><select value={draft.status} onChange={event => update('status', event.target.value)}>{ENQUIRY_STATUSES.map(status => <option key={status}>{status}</option>)}</select></Field>
          <Field label="Follow-up date"><input type="date" value={draft.followUpDate} onChange={event => update('followUpDate', event.target.value)} /></Field>
          <div className="full-width"><Field label="Requirements"><textarea rows={3} maxLength={2000} value={draft.requirements} onChange={event => update('requirements', event.target.value)} placeholder="Plot preferences, budget and requirements" /></Field></div>
          <div className="full-width"><Field label="Notes"><textarea rows={4} maxLength={4000} value={draft.notes} onChange={event => update('notes', event.target.value)} placeholder="Conversation details and agreed next action" /></Field></div>
        </div>
        <div className="form-actions"><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" icon={UsersRound} disabled={stale || blocked}>{locked ? 'Saving…' : record ? 'Save enquiry' : 'Create enquiry'}</Button></div>
      </fieldset>
    </form>
  </Modal>;
}

function ReasonDialog({ title, description, actionLabel, operation, payload, latestRecord, revision, mutate, saving, onClose, danger = false }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [baseRevision, setBaseRevision] = useState(revision);
  const inFlight = useRef(false);
  const locked = Boolean(saving || busy);
  const stale = Boolean(revision && revision !== baseRevision);
  const close = () => { if (!inFlight.current) onClose(); };

  async function submit(event) {
    event.preventDefault();
    if (locked || inFlight.current) return;
    if (stale || !latestRecord) { setError('Review the updated record before confirming this change.'); return; }
    if (reason.trim().length < 3) { setError('Enter a short explanation for the record.'); return; }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await mutate(operation, { ...payload, reason: reason.trim() }); onClose(); }
    catch (failure) { setError(failure?.message || 'This change could not be saved. Your explanation has been kept.'); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <Modal title={title} subtitle={description} onClose={close}><form onSubmit={submit}><Notice error={error} /><DraftReview stale={stale} latestRecord={latestRecord} existing fields={latestRecord?.particulars ? [['particulars', 'Particulars'], ['date', 'Date'], ['received', 'Received'], ['expended', 'Expended'], ['status', 'Status']] : [['name', 'Buyer'], ['status', 'Status'], ['followUpDate', 'Follow-up date'], ['archived', 'Archived']]} disabled={locked} onReview={() => { setBaseRevision(revision); setError(''); }} /><fieldset disabled={locked} className="ops-fieldset"><Field label="Reason"><textarea required autoFocus minLength={3} maxLength={1000} rows={4} value={reason} onChange={event => setReason(event.target.value)} /></Field><div className="form-actions"><Button onClick={close}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} type="submit" disabled={stale || !latestRecord}>{locked ? 'Saving…' : actionLabel}</Button></div></fieldset></form></Modal>;
}

export function Enquiries({ records = [], plots = [], revision, mutate, saving = false }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All statuses');
  const [followUp, setFollowUp] = useState('All follow-ups');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [error, setError] = useState('');
  const today = localDate();
  const active = useMemo(() => records.filter(record => !record.archived), [records]);
  const open = active.filter(record => !['Booked', 'Closed'].includes(record.status));
  const overdue = open.filter(record => record.followUpDate && record.followUpDate < today);
  const dueToday = open.filter(record => record.followUpDate === today);
  const filtered = useMemo(() => records.filter(record => {
    if (record.archived && !includeArchived) return false;
    if (status !== 'All statuses' && record.status !== status) return false;
    const isOpen = !record.archived && !['Booked', 'Closed'].includes(record.status);
    if (followUp === 'Overdue' && (!isOpen || !record.followUpDate || record.followUpDate >= today)) return false;
    if (followUp === 'Due today' && (!isOpen || record.followUpDate !== today)) return false;
    if (followUp === 'Upcoming' && (!isOpen || !record.followUpDate || record.followUpDate <= today)) return false;
    if (followUp === 'Not scheduled' && record.followUpDate) return false;
    const query = search.trim().toLowerCase();
    return !query || `${record.name} ${record.phone} ${record.interestedPlot} ${record.requirements} ${record.notes}`.toLowerCase().includes(query);
  }).sort((a, b) => {
    if (followUp !== 'All follow-ups' && followUp !== 'Not scheduled') return String(a.followUpDate).localeCompare(String(b.followUpDate)) || String(a.name).localeCompare(String(b.name));
    return String(b.date).localeCompare(String(a.date)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  }), [records, search, status, followUp, includeArchived, today]);

  function runPrint(action) { try { action(); setError(''); } catch (failure) { setError(failure.message); } }
  function exportEnquiries() {
    downloadCsv(`nisarg-enquiries-${today}.csv`, ['ID', 'Date', 'Buyer name', 'Phone', 'Interested plot', 'Requirements', 'Status', 'Follow-up date', 'Notes', 'Archived'], filtered.map(record => [record.id, record.date, record.name, record.phone, record.interestedPlot, record.requirements, record.status, record.followUpDate, record.notes, record.archived ? 'Yes' : 'No']));
  }

  return <div className="view-stack ops-view">
    <div className="summary-grid"><OperationStat label="Open enquiries" value={open.length} detail="Active conversations" icon={UsersRound} /><OperationStat label="Follow-ups today" value={dueToday.length} detail="Open enquiries due today" icon={CalendarClock} tone="stat-received" /><OperationStat label="Overdue follow-ups" value={overdue.length} detail="Open enquiries needing attention" icon={CalendarClock} /><OperationStat label="Booked" value={active.filter(record => record.status === 'Booked').length} detail="Marked booked in the register" icon={FileText} /></div>
    <Notice error={error} onClear={() => setError('')} />
    <section className="panel">
      <div className="panel-header"><div><h2>Buyer enquiries</h2><p className="text-muted">Conversation history, plot interest and scheduled follow-ups.</p></div><div className="ops-actions"><Button icon={Printer} onClick={() => runPrint(printBlankEnquiry)}>Blank enquiry form</Button><Button variant="primary" icon={Plus} disabled={saving} onClick={() => setEditing({ record: null, key: uid('form') })}>New enquiry</Button></div></div>
      <div className="toolbar ops-toolbar"><SearchField value={search} onChange={setSearch} label="Search name, phone, plot or notes…" /><div className="toolbar-actions"><select className="filter-select" value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter enquiries by status"><option>All statuses</option>{ENQUIRY_STATUSES.map(value => <option key={value}>{value}</option>)}</select><select className="filter-select" value={followUp} onChange={event => setFollowUp(event.target.value)} aria-label="Filter follow-ups">{['All follow-ups', 'Overdue', 'Due today', 'Upcoming', 'Not scheduled'].map(value => <option key={value}>{value}</option>)}</select></div></div>
      <div className="ops-filter-summary"><label className="ops-check"><input type="checkbox" checked={includeArchived} onChange={event => setIncludeArchived(event.target.checked)} />Include archived enquiries</label><span>{filtered.length} {filtered.length === 1 ? 'enquiry' : 'enquiries'} shown</span></div>
      {!filtered.length ? <EmptyState icon={UsersRound} title={records.length ? 'No matching enquiries' : 'Your enquiry register is ready'} description={records.length ? 'Adjust the search or filters to find another conversation.' : 'Create an enquiry to save the buyer’s details and schedule your next follow-up.'}>{!records.length && <Button icon={Plus} variant="primary" disabled={saving} onClick={() => setEditing({ record: null, key: uid('form') })}>Create first enquiry</Button>}</EmptyState> : <div className="table-wrap"><table className="data-table ops-enquiry-table"><thead><tr><th>Buyer / enquiry date</th><th>Plot interest / requirements</th><th>Status</th><th>Follow-up</th><th className="no-print">Actions</th></tr></thead><tbody>{filtered.map(record => {
        const follow = followUpLabel(record, today);
        return <tr key={record.id} className={record.archived ? 'ops-archived-row' : ''}><td><strong>{record.name || 'Name not recorded'}</strong><span className="cell-secondary">{record.phone || 'Phone not recorded'}</span><span className="cell-secondary">{dateLabel(record)}</span></td><td><strong>{record.interestedPlot ? `Plot interest: ${record.interestedPlot}` : 'Plot not selected'}</strong><span className="cell-secondary ops-long-text">{record.requirements || 'No requirements recorded'}</span>{record.notes && <span className="cell-secondary ops-long-text">{record.notes}</span>}</td><td><span className={`status-badge ${enquiryStatusClass(record.status)}`}>{record.status}</span>{record.archived && <span className="ops-secondary-badge">Archived</span>}</td><td><span className={`ops-follow-up ${follow.tone}`}>{follow.label}</span></td><td className="no-print"><div className="ops-row-actions">{!record.archived && <Button icon={Pencil} disabled={saving} onClick={() => setEditing({ record, key: record.id })} aria-label={`Edit enquiry for ${record.name}`}>Edit</Button>}<Button icon={record.archived ? ArchiveRestore : Archive} disabled={saving} onClick={() => setArchiveTarget(record)} aria-label={`${record.archived ? 'Restore' : 'Archive'} enquiry for ${record.name}`}>{record.archived ? 'Restore' : 'Archive'}</Button></div></td></tr>;
      })}</tbody></table></div>}
      <div className="panel-footer ops-panel-footer"><span className="text-muted">Archived enquiries remain available in this register.</span><div className="ops-actions"><Button icon={Download} disabled={!filtered.length} onClick={exportEnquiries}>Export CSV</Button><Button icon={Printer} disabled={!filtered.length} onClick={() => runPrint(() => printReport({ title: 'Buyer enquiry register', subtitle: `${filtered.length} selected records · Printed ${dateLabel({ date: today })}`, columns: ['Date', 'Buyer / phone', 'Plot interest', 'Status', 'Follow-up', 'Notes'], rows: filtered.map(record => [dateLabel(record), `${record.name}\n${record.phone}`, record.interestedPlot || '—', `${record.status}${record.archived ? ' · Archived' : ''}`, record.followUpDate ? dateLabel({ date: record.followUpDate }) : '—', [record.requirements, record.notes].filter(Boolean).join('\n')]), footer: 'This report reflects the current search and filters.' }))}>Print register</Button></div></div>
    </section>
    {editing && <EnquiryForm key={editing.key} record={editing.record} latestRecord={records.find(record => record.id === editing.record?.id)} revision={revision} plots={plots} mutate={mutate} saving={saving} onClose={() => setEditing(null)} />}
    {archiveTarget && <ReasonDialog title={archiveTarget.archived ? 'Restore enquiry' : 'Archive enquiry'} description={`${archiveTarget.name} · ${archiveTarget.archived ? 'Return this enquiry to the active register.' : 'Keep the record and hide it from the active register.'}`} actionLabel={archiveTarget.archived ? 'Restore enquiry' : 'Archive enquiry'} operation="enquiry.archive" payload={{ id: archiveTarget.id, archived: !archiveTarget.archived }} latestRecord={records.find(record => record.id === archiveTarget.id)} revision={revision} mutate={mutate} saving={saving} onClose={() => setArchiveTarget(null)} />}
  </div>;
}

function readAmount(value) {
  const text = String(value).trim().replaceAll(',', '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a positive amount with no more than two decimal places.');
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))) throw new Error('Enter a valid amount greater than zero.');
  return Math.round(amount * 100) / 100;
}

function ExpenditureForm({ record, latestRecord, revision, divisions, mutate, saving, onClose }) {
  const [draft, setDraft] = useState(() => ({ id: record?.id || uid('cashflow'), date: record?.date || localDate(), particulars: record?.particulars || '', group: record?.group || 'Other', division: record?.division || '', direction: Number(record?.received) > 0 ? 'received' : 'expended', amount: record ? String(Number(record.received) > 0 ? record.received : record.expended) : '', reason: '' }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [baseRevision, setBaseRevision] = useState(revision);
  const inFlight = useRef(false);
  const locked = Boolean(saving || busy);
  const stale = Boolean(revision && revision !== baseRevision);
  const blocked = Boolean(record && (!latestRecord || latestRecord.status === 'void'));
  const update = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  const close = () => { if (!inFlight.current) onClose(); };

  async function save(event) {
    event.preventDefault();
    if (locked || inFlight.current) return;
    if (stale || blocked) { setError('Review the updated record before saving this draft.'); return; }
    let amount;
    try { amount = readAmount(draft.amount); } catch (failure) { setError(failure.message); return; }
    if (!draft.particulars.trim()) { setError('Enter what this money was received or spent for.'); return; }
    if (record && draft.reason.trim().length < 3) { setError('Explain why this entry is being corrected.'); return; }
    const payload = { id: draft.id, date: draft.date, particulars: draft.particulars.trim(), group: draft.group, division: draft.division.trim(), received: draft.direction === 'received' ? amount : 0, expended: draft.direction === 'expended' ? amount : 0, ...(record ? { reason: draft.reason.trim() } : {}) };
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await mutate('expenditure.save', payload); onClose(); }
    catch (failure) { setError(failure?.message || 'This entry could not be saved. Your entered details are still here.'); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return <Modal title={record ? 'Correct cash-flow entry' : 'New cash-flow entry'} subtitle="This ledger is separate from buyer payments and primary sale receipts." onClose={close} wide><form onSubmit={save}><Notice error={error} /><DraftReview stale={stale} blocked={blocked} latestRecord={latestRecord} existing={Boolean(record)} fields={['date', 'particulars', 'group', 'division', 'received', 'expended', 'status'].map(key => [key, key])} disabled={locked} onReview={() => { setBaseRevision(revision); setError(''); }} /><fieldset disabled={locked} className="ops-fieldset"><div className="form-grid">
    <Field label="Entry date"><input required type="date" value={draft.date} onChange={event => update('date', event.target.value)} /></Field>
    <Field label="Entry type"><select value={draft.direction} onChange={event => update('direction', event.target.value)}><option value="expended">Money spent</option><option value="received">Money received</option></select></Field>
    <div className="full-width"><Field label="Particulars"><textarea required autoFocus rows={3} maxLength={2000} value={draft.particulars} onChange={event => update('particulars', event.target.value)} placeholder="Describe the receipt or expense" /></Field></div>
    <Field label="Group"><select value={draft.group} onChange={event => update('group', event.target.value)}>{EXPENDITURE_GROUPS.map(group => <option key={group}>{group}</option>)}</select></Field>
    <Field label="Division" hint="Use the same division name to group related entries."><input list="cashflow-division-options" maxLength={120} value={draft.division} onChange={event => update('division', event.target.value)} /><datalist id="cashflow-division-options">{divisions.map(division => <option key={division} value={division} />)}</datalist></Field>
    <Field label="Amount (₹)"><input required inputMode="decimal" value={draft.amount} onChange={event => update('amount', event.target.value)} placeholder="0.00" /></Field>
    <div className="ops-entry-explanation"><span className="text-muted">{draft.direction === 'received' ? 'This increases money received in the project cash-flow ledger.' : 'This increases expenditure in the project cash-flow ledger.'}</span></div>
    {record && <div className="full-width"><Field label="Reason for correction"><textarea required minLength={3} maxLength={1000} rows={3} value={draft.reason} onChange={event => update('reason', event.target.value)} /></Field></div>}
    </div><div className="form-actions"><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" icon={Receipt} disabled={stale || blocked}>{locked ? 'Saving…' : record ? 'Save correction' : 'Create entry'}</Button></div></fieldset></form></Modal>;
}

export function Expenditure({ records = [], revision, mutate, saving = false }) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('All groups');
  const [division, setDivision] = useState('All divisions');
  const [status, setStatus] = useState('Active entries');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [breakdownBy, setBreakdownBy] = useState('group');
  const [editing, setEditing] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [error, setError] = useState('');
  const divisions = useMemo(() => [...new Set(records.map(record => record.division).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [records]);
  const filtered = useMemo(() => records.filter(record => {
    if (status === 'Active entries' && record.status === 'void') return false;
    if (status === 'Voided entries' && record.status !== 'void') return false;
    if (group !== 'All groups' && record.group !== group) return false;
    if (division !== 'All divisions' && (division === 'Unassigned' ? Boolean(record.division) : record.division !== division)) return false;
    if (from && record.date < from) return false;
    if (to && record.date > to) return false;
    const query = search.trim().toLowerCase();
    return !query || `${record.particulars} ${record.group} ${record.division} ${record.date}`.toLowerCase().includes(query);
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [records, search, group, division, status, from, to]);
  const active = filtered.filter(record => record.status !== 'void');
  const received = sumMoney(active, 'received');
  const expended = sumMoney(active, 'expended');
  const balance = Math.round((received - expended) * 100) / 100;
  const breakdown = useMemo(() => {
    const buckets = new Map();
    for (const record of filtered.filter(row => row.status !== 'void')) {
      const label = record[breakdownBy] || 'Unassigned';
      if (!buckets.has(label)) buckets.set(label, []);
      buckets.get(label).push(record);
    }
    return [...buckets].map(([label, rows]) => ({ label, count: rows.length, received: sumMoney(rows, 'received'), expended: sumMoney(rows, 'expended') })).sort((a, b) => b.expended - a.expended || a.label.localeCompare(b.label));
  }, [filtered, breakdownBy]);
  const today = localDate();
  const dateError = from && to && from > to ? 'The start date must be on or before the end date.' : '';
  const columns = ['Date', 'Particulars', 'Group', 'Division', 'Received (₹)', 'Expended (₹)', 'Status'];

  function exportLedger() {
    downloadCsv(`nisarg-cash-flow-${today}.csv`, ['ID', ...columns, 'Created at', 'Updated at'], filtered.map(record => [record.id, record.date, record.particulars, record.group, record.division, Number(record.received || 0), Number(record.expended || 0), record.status === 'void' ? 'Voided' : 'Active', record.createdAt || '', record.updatedAt || '']));
  }
  function printLedger() {
    try {
      printReport({ title: 'Project cash-flow ledger', subtitle: `${filtered.length} selected entries · ${from || 'Beginning'} to ${to || 'Latest'} · Printed ${dateLabel({ date: today })}`, columns, rows: filtered.map(record => [dateLabel(record), record.particulars, record.group, record.division || 'Unassigned', currency(record.received), currency(record.expended), record.status === 'void' ? 'Voided' : 'Active']), footer: `Active selected entries only: received ${currency(received)}, expended ${currency(expended)}, net movement ${currency(balance)}. Voided entries are excluded from totals. This ledger is separate from primary buyer receipts.` });
      setError('');
    } catch (failure) { setError(failure.message); }
  }

  return <div className="view-stack ops-view">
    <div className="summary-grid three"><OperationStat label="Money received" value={<Money value={received} compact />} detail="Active entries in the current filters" icon={ArrowDownLeft} tone="stat-received" /><OperationStat label="Money spent" value={<Money value={expended} compact />} detail="Active entries in the current filters" icon={ArrowUpRight} /><OperationStat label="Net movement" value={<Money value={balance} compact />} detail="Receipts less expenditure · selected entries" icon={Wallet} /></div>
    <Notice error={error} onClear={() => setError('')} />
    <section className="panel"><div className="panel-header"><div><h2>Project cash flow</h2><p className="text-muted">Receipts and expenditure by group and division. Kept separate from buyer payments.</p></div><Button icon={Plus} variant="primary" disabled={saving} onClick={() => setEditing({ record: null, key: uid('form') })}>New entry</Button></div>
      <div className="toolbar ops-toolbar"><SearchField value={search} onChange={setSearch} label="Search particulars, group or division…" /><div className="toolbar-actions"><select className="filter-select" value={group} onChange={event => setGroup(event.target.value)} aria-label="Filter cash flow by group"><option>All groups</option>{EXPENDITURE_GROUPS.map(value => <option key={value}>{value}</option>)}</select><select className="filter-select" value={division} onChange={event => setDivision(event.target.value)} aria-label="Filter cash flow by division"><option>All divisions</option><option>Unassigned</option>{divisions.filter(value => value !== 'Unassigned').map(value => <option key={value}>{value}</option>)}</select><select className="filter-select" value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter cash flow by record status"><option>Active entries</option><option>All entries</option><option>Voided entries</option></select></div></div>
      <div className="ops-date-filters"><label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label><Button onClick={() => { setSearch(''); setGroup('All groups'); setDivision('All divisions'); setStatus('Active entries'); setFrom(''); setTo(''); }}>Reset filters</Button><span className="text-muted">{filtered.length} entries · {active.length} included in totals</span></div>
      {dateError && <div className="ops-inline-error" role="alert">{dateError}</div>}
      {!filtered.length ? <EmptyState icon={Receipt} title={records.length ? 'No matching entries' : 'Start the project cash-flow ledger'} description={records.length ? 'Adjust the date range, search or filters.' : 'Record money received or spent, with a group and division for reporting.'}>{!records.length && <Button variant="primary" icon={Plus} disabled={saving} onClick={() => setEditing({ record: null, key: uid('form') })}>Create first entry</Button>}</EmptyState> : <div className="table-wrap"><table className="data-table ops-ledger-table"><thead><tr><th>Date / status</th><th>Particulars</th><th>Group / division</th><th className="number">Received</th><th className="number">Expended</th><th className="no-print">Actions</th></tr></thead><tbody>{filtered.map(record => <tr key={record.id} className={record.status === 'void' ? 'ops-void-row' : ''}><td>{dateLabel(record)}{record.status === 'void' && <span className="ops-secondary-badge">Voided</span>}</td><td className="ops-particulars">{record.particulars}</td><td>{record.group}<span className="cell-secondary">{record.division || 'Unassigned division'}</span></td><td className="number"><Money value={record.received || 0} /></td><td className="number"><Money value={record.expended || 0} /></td><td className="no-print">{record.status !== 'void' ? <div className="ops-row-actions"><Button icon={Pencil} disabled={saving} onClick={() => setEditing({ record, key: record.id })} aria-label={`Correct ${record.particulars}`}>Correct</Button><Button icon={XCircle} disabled={saving} onClick={() => setVoidTarget(record)} aria-label={`Void ${record.particulars}`}>Void</Button></div> : <span className="subtle">Retained for audit</span>}</td></tr>)}</tbody><tfoot><tr><th colSpan={3}>Active selected entries</th><th className="number"><Money value={received} /></th><th className="number"><Money value={expended} /></th><th className="no-print" /></tr></tfoot></table></div>}
      <div className="panel-footer ops-panel-footer"><span className="text-muted">Corrections and voids require a recorded reason.</span><div className="ops-actions"><Button icon={Download} disabled={!filtered.length || Boolean(dateError)} onClick={exportLedger}>Export CSV</Button><Button icon={Printer} disabled={!filtered.length || Boolean(dateError)} onClick={printLedger}>Print ledger</Button></div></div>
    </section>
    <section className="panel"><div className="panel-header"><div><h2>{breakdownBy === 'group' ? 'Group totals' : 'Division totals'}</h2><p className="text-muted">Active entries in the current filters. Voided records are excluded.</p></div><div className="segmented"><button type="button" aria-pressed={breakdownBy === 'group'} onClick={() => setBreakdownBy('group')}>By group</button><button type="button" aria-pressed={breakdownBy === 'division'} onClick={() => setBreakdownBy('division')}>By division</button></div></div>{breakdown.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>{breakdownBy === 'group' ? 'Group' : 'Division'}</th><th className="number">Entries</th><th className="number">Received</th><th className="number">Expended</th><th className="number">Net movement</th></tr></thead><tbody>{breakdown.map(row => <tr key={row.label}><td>{row.label}</td><td className="number">{row.count}</td><td className="number"><Money value={row.received} /></td><td className="number"><Money value={row.expended} /></td><td className="number"><Money value={Math.round((row.received - row.expended) * 100) / 100} /></td></tr>)}</tbody></table></div> : <EmptyState icon={Receipt} title="No active entries to summarize" description="Choose a different filter or create a cash-flow entry." />}</section>
    {editing && <ExpenditureForm key={editing.key} record={editing.record} latestRecord={records.find(record => record.id === editing.record?.id)} revision={revision} divisions={divisions} mutate={mutate} saving={saving} onClose={() => setEditing(null)} />}
    {voidTarget && <ReasonDialog title="Void cash-flow entry" description={`${voidTarget.particulars} · This entry stays in the audit history and is excluded from cash-flow totals.`} actionLabel="Void entry" operation="expenditure.void" payload={{ id: voidTarget.id }} latestRecord={records.find(record => record.id === voidTarget.id)} revision={revision} mutate={mutate} saving={saving} onClose={() => setVoidTarget(null)} danger />}
  </div>;
}
