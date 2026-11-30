import React, { useEffect, useRef, useState } from 'react';
import { Plus, Pencil, Archive, RotateCcw, FileText, Link2, Upload, Download, Printer, ArrowLeft, X, ShieldCheck, MapPinned, AlertCircle, Save } from 'lucide-react';
import { Button, Money, StatusBadge, Modal, EmptyState, Field } from './shared.jsx';
import { plotTotals, dateLabel, localDate, uid, currency } from './model.js';
import { ManagedFileAction, ManagedFileImage } from './managed-files.jsx';
import './plot-workspace.css';

const DIRECTIONS = ['north', 'south', 'east', 'west'];
const STATUSES = ['Not recorded', 'Available', 'Booked', 'Sold', 'On Hold', 'Reserved', 'Under Construction'];
const LEDGERS = { primary: 'Buyer receipts', resale: 'Resale receipts', payoutPrimary: 'Primary payout', payoutSecondary: 'Additional payout' };
const emptyText = value => value === 'Not recorded' || value == null ? '' : String(value);
const shown = value => value === '' || value === null || value === undefined ? 'Not recorded' : value;
const round = value => Math.round(Number(value) * 100) / 100;
const sum = entries => entries.filter(entry => entry.status !== 'void').reduce((value, entry) => value + Math.round(Number(entry.amount) * 100), 0) / 100;
const safeLink = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch { return null; } };

function useDraftWarning(enabled) {
  useEffect(() => {
    if (!enabled) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [enabled]);
}

function number(value, label, { optional = false, positive = false, nonnegative = false, money = false } = {}) {
  if (String(value).trim() === '') { if (optional) return null; throw new Error(`${label} is required.`); }
  const result = Number(value);
  if (!Number.isFinite(result) || !Number.isSafeInteger(Math.round(result * 100))) throw new Error(`${label} must be a valid number.`);
  if (positive && result <= 0) throw new Error(`${label} must be greater than zero.`);
  if (nonnegative && result < 0) throw new Error(`${label} cannot be negative.`);
  if (money && Math.abs(result * 100 - Math.round(result * 100)) > 0.001) throw new Error(`${label} can have at most two decimal places.`);
  return result;
}

function useSubmit(mutate, saving, onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false);
  const submit = async (operation, createPayload) => {
    if (working.current || saving) return;
    working.current = true; setBusy(true); setError('');
    try {
      const payload = typeof createPayload === 'function' ? await createPayload() : createPayload;
      const state = await mutate(operation, payload);
      working.current = false; setBusy(false); onDone?.(state);
    } catch (failure) {
      setError(failure?.message || 'The change could not be saved. Your entered values are still here.');
      working.current = false; setBusy(false);
    }
  };
  return { submit, error, busy: busy || saving };
}

function FormActions({ busy, disabled = false, error, onCancel, label = 'Save changes' }) {
  return <><div className="pw-form-error" role="alert">{error && <><AlertCircle size={17} /><span>{error}</span></>}</div><div className="form-actions pw-actions"><Button onClick={onCancel} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" icon={Save} disabled={busy || disabled}>{busy ? 'Saving…' : label}</Button></div></>;
}

function Section({ title, description, children }) {
  return <section className="pw-form-section"><div><h3>{title}</h3>{description && <p className="text-muted">{description}</p>}</div>{children}</section>;
}

function PlotRecordForm({ plot, existingPlotNumbers = [], mutate, saving, onDone, onCancel }) {
  const create = !plot;
  const [form, setForm] = useState(() => ({
    plotNo: plot?.plotNo ?? '', areaSqM: plot?.areaSqM ?? '', areaSqFt: plot?.areaSqFt ?? '',
    layoutNo: emptyText(plot?.layoutNo), surveyNo: emptyText(plot?.surveyNo), status: plot?.status || 'Available',
    plotType: emptyText(plot?.plotType), reservation: emptyText(plot?.reservation),
    dimensions: Object.fromEntries(DIRECTIONS.map(direction => [direction, plot?.dimensions?.[direction] ?? ''])),
    surroundings: Object.fromEntries(DIRECTIONS.map(direction => [direction, { type: emptyText(plot?.surroundings?.[direction]?.type), detail: emptyText(plot?.surroundings?.[direction]?.detail) }])),
    client: Object.fromEntries(['name', 'city', 'phone', 'email', 'address', 'date', 'notes'].map(key => [key, emptyText(plot?.client?.[key])])),
    financials: Object.fromEntries(['ratePerSqFt', 'finalValue', 'expectedCheque', 'expectedCash'].map(key => [key, plot?.financials?.[key] ?? 0]))
  }));
  const { submit, error, busy } = useSubmit(mutate, saving, state => onDone?.(state, Number(form.plotNo)));
  const update = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const nested = (category, key, value) => setForm(previous => ({ ...previous, [category]: { ...previous[category], [key]: value } }));
  const payload = () => {
    const plotNo = number(form.plotNo, 'Plot number', { positive: true });
    if (!Number.isSafeInteger(plotNo)) throw new Error('Use a whole number for the plot number.');
    if (create && existingPlotNumbers.includes(plotNo)) throw new Error('That plot number already exists, including archived plots. Choose a unique number.');
    const financials = Object.fromEntries(Object.entries(form.financials).map(([key, value]) => [key, number(value, key === 'finalValue' ? 'Negotiated value' : key, { nonnegative: true, money: true })]));
    if (Math.round(financials.expectedCheque * 100) + Math.round(financials.expectedCash * 100) !== Math.round(financials.finalValue * 100)) throw new Error('Expected cheque plus expected cash must equal the negotiated value.');
    return { ...form, plotNo, areaSqM: number(form.areaSqM, 'Area in square metres', { nonnegative: true }), areaSqFt: number(form.areaSqFt, 'Area in square feet', { nonnegative: true }), dimensions: Object.fromEntries(DIRECTIONS.map(direction => [direction, number(form.dimensions[direction], `${direction} dimension`, { optional: true, nonnegative: true })])), financials };
  };
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit(create ? 'plot.create' : 'plot.update', payload); }}>
    <Section title={create ? 'Create plot record' : 'Plot details'} description="Unknown details can stay blank. The plot number is permanent once created.">
      <div className="pw-grid four"><Field label="Plot number"><input type="number" min="1" step="1" required value={form.plotNo} disabled={!create || busy} onChange={event => update('plotNo', event.target.value)} /></Field><Field label="Status"><select value={form.status} onChange={event => update('status', event.target.value)}>{STATUSES.map(status => <option key={status}>{status}</option>)}</select></Field><Field label="Layout number"><input maxLength="120" value={form.layoutNo} onChange={event => update('layoutNo', event.target.value)} /></Field><Field label="Survey number"><input maxLength="120" value={form.surveyNo} onChange={event => update('surveyNo', event.target.value)} /></Field></div>
      <div className="pw-grid"><Field label="Plot type"><select value={form.plotType} onChange={event => update('plotType', event.target.value)}><option value="">Not recorded</option>{['Residential', 'Commercial', 'Reserved', 'Others'].map(value => <option key={value}>{value}</option>)}</select></Field><Field label="Reservation"><select value={form.reservation} onChange={event => update('reservation', event.target.value)}><option value="">Not recorded</option>{['Free hold', 'Open space', 'Amenity space', 'Others'].map(value => <option key={value}>{value}</option>)}</select></Field></div>
    </Section>
    <Section title="Area and boundaries" description="Area conversion is suggested when square metres change; both recorded measurements remain visible."><div className="pw-grid"><Field label="Area (sq.m)"><input type="number" min="0" step="0.01" required value={form.areaSqM} onChange={event => { const value = event.target.value; setForm(previous => ({ ...previous, areaSqM: value, areaSqFt: value === '' ? '' : round(Number(value) * 10.7639) })); }} /></Field><Field label="Area (sq.ft)"><input type="number" min="0" step="0.01" required value={form.areaSqFt} onChange={event => update('areaSqFt', event.target.value)} /></Field></div><div className="pw-grid four">{DIRECTIONS.map(direction => <Field key={direction} label={`${direction[0].toUpperCase() + direction.slice(1)} boundary (m)`}><input type="number" min="0" step="0.01" value={form.dimensions[direction]} onChange={event => nested('dimensions', direction, event.target.value)} /></Field>)}</div><div className="pw-grid">{DIRECTIONS.map(direction => <div className="pw-boundary" key={direction}><h4>{direction[0].toUpperCase() + direction.slice(1)} surroundings</h4><div className="pw-grid"><Field label="Boundary type"><select value={form.surroundings[direction].type} onChange={event => nested('surroundings', direction, { ...form.surroundings[direction], type: event.target.value })}><option value="">Not recorded</option><option value="Plot">Adjacent plot</option><option value="Road">Road</option><option value="Other">Other</option></select></Field><Field label="Boundary details"><input maxLength="500" value={form.surroundings[direction].detail} onChange={event => nested('surroundings', direction, { ...form.surroundings[direction], detail: event.target.value })} /></Field></div></div>)}</div></Section>
    <Section title="Buyer and booking" description="Leave the buyer blank for an unallocated plot."><div className="pw-grid"><Field label="Buyer / client name"><input maxLength="300" value={form.client.name} onChange={event => nested('client', 'name', event.target.value)} /></Field><Field label="City"><input maxLength="150" value={form.client.city} onChange={event => nested('client', 'city', event.target.value)} /></Field><Field label="Phone"><input type="tel" maxLength="80" value={form.client.phone} onChange={event => nested('client', 'phone', event.target.value)} /></Field><Field label="Email"><input type="email" maxLength="250" value={form.client.email} onChange={event => nested('client', 'email', event.target.value)} /></Field><Field label="Booking / registry date"><input type="date" value={form.client.date} onChange={event => nested('client', 'date', event.target.value)} /></Field></div><Field label="Address"><textarea rows="2" maxLength="2000" value={form.client.address} onChange={event => nested('client', 'address', event.target.value)} /></Field><Field label="Notes / agreements"><textarea rows="3" maxLength="5000" value={form.client.notes} onChange={event => nested('client', 'notes', event.target.value)} /></Field></Section>
    <Section title="Agreed value and allocation" description="Saving these fields preserves recorded receipts and payment history."><div className="pw-grid"><Field label="Rate per sq.ft (₹)"><input type="number" min="0" step="0.01" required value={form.financials.ratePerSqFt} onChange={event => nested('financials', 'ratePerSqFt', event.target.value)} /></Field><Field label="Negotiated value (₹)"><input type="number" min="0" step="0.01" required value={form.financials.finalValue} onChange={event => nested('financials', 'finalValue', event.target.value)} /></Field><Field label="Expected cheque / bank (₹)"><input type="number" min="0" step="0.01" required value={form.financials.expectedCheque} onChange={event => nested('financials', 'expectedCheque', event.target.value)} /></Field><Field label="Expected cash (₹)"><input type="number" min="0" step="0.01" required value={form.financials.expectedCash} onChange={event => nested('financials', 'expectedCash', event.target.value)} /></Field></div><div className="pw-actions"><Button className="small" onClick={() => nested('financials', 'finalValue', round(Number(form.areaSqFt) * Number(form.financials.ratePerSqFt)))}>Calculate value from rate</Button><Button className="small" onClick={() => nested('financials', 'expectedCash', round(Number(form.financials.finalValue) - Number(form.financials.expectedCheque)))}>Allocate remaining value to cash</Button></div></Section>
    <FormActions busy={busy} error={error} onCancel={onCancel} label={create ? 'Create plot' : 'Save plot details'} />
  </form>;
}

export function CreatePlot({ existingPlotNumbers, mutate, saving, onClose, onCreated }) {
  const [discard, setDiscard] = useState(false);
  useDraftWarning(true);
  return <Modal title="New plot" subtitle="Add a permanent plot record to your connected Sheet." wide onClose={() => { if (!saving) setDiscard(true); }}>
    {discard && <DiscardNotice onKeep={() => setDiscard(false)} onDiscard={onClose} />}
    <PlotRecordForm existingPlotNumbers={existingPlotNumbers} mutate={mutate} saving={saving} onDone={onCreated} onCancel={() => setDiscard(true)} />
  </Modal>;
}

function DiscardNotice({ onKeep, onDiscard }) {
  return <div className="pw-discard" role="alert"><strong>Leave without saving this form?</strong><p>Your entered changes will be discarded.</p><div className="pw-actions"><Button onClick={onKeep}>Keep editing</Button><Button variant="danger" onClick={onDiscard}>Discard changes</Button></div></div>;
}

function PaymentForm({ plot, entry, ledger, mutate, saving, blocked = false, onDone, onCancel }) {
  const [form, setForm] = useState(() => ({ id: entry?.id || uid('pay'), date: entry ? entry.date || '' : localDate(), mode: entry?.mode || 'Cheque', amount: entry?.amount ?? '', reference: entry?.reference || '', note: entry?.note || '', reason: '' }));
  const { submit, error, busy } = useSubmit(mutate, saving, onDone);
  const update = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit('payment.save', () => { const amount = number(form.amount, 'Amount', { money: true }); if (!amount) throw new Error('Amount cannot be zero.'); if (entry && !form.reason.trim()) throw new Error('Explain why this payment is being corrected.'); return { id: form.id, plotNo: plot.plotNo, ledger, date: form.date, mode: form.mode, amount, reference: form.reference, note: form.note, ...(entry ? { reason: form.reason.trim() } : {}) }; }); }}><Section title={`${entry ? 'Correct' : 'Add'} ${LEDGERS[ledger].toLowerCase()}`} description={ledger === 'primary' ? 'New entries are added to the undated opening balance. Use a negative amount for a refund or adjustment.' : 'This separate ledger does not change primary buyer receipts.'}><div className="pw-grid"><Field label="Recorded payment date"><input type="date" required value={form.date} onChange={event => update('date', event.target.value)} /></Field><Field label="Payment mode"><select value={form.mode} onChange={event => update('mode', event.target.value)}><option value="Cheque">Cheque / bank</option><option value="Cash">Cash</option></select></Field><Field label="Amount (₹)"><input type="number" step="0.01" required value={form.amount} onChange={event => update('amount', event.target.value)} /></Field><Field label="Reference"><input maxLength="500" value={form.reference} onChange={event => update('reference', event.target.value)} /></Field></div><Field label="Note"><textarea rows="2" maxLength="2000" value={form.note} onChange={event => update('note', event.target.value)} /></Field>{entry && <Field label="Reason for correction"><textarea rows="2" required maxLength="1000" value={form.reason} onChange={event => update('reason', event.target.value)} /></Field>}</Section><FormActions busy={busy} disabled={blocked} error={error} onCancel={onCancel} label={entry ? 'Save correction' : 'Record payment'} /></form>;
}

function ReasonForm({ title, description, operation, payload, mutate, saving, onDone, onCancel, label }) {
  const [reason, setReason] = useState('');
  const { submit, error, busy } = useSubmit(mutate, saving, onDone);
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit(operation, () => { if (!reason.trim()) throw new Error('A reason is required.'); return { ...payload, reason: reason.trim() }; }); }}><Section title={title} description={description}><Field label="Reason"><textarea required rows="3" maxLength="1000" value={reason} onChange={event => setReason(event.target.value)} /></Field></Section><FormActions busy={busy} error={error} onCancel={onCancel} label={label} /></form>;
}

function OpeningForm({ plot, mutate, saving, onDone, onCancel }) {
  const [cheque, setCheque] = useState(plot.financials.openingReceivedCheque ?? 0);
  const [cash, setCash] = useState(plot.financials.openingReceivedCash ?? 0);
  const [reason, setReason] = useState('');
  const { submit, error, busy } = useSubmit(mutate, saving, onDone);
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit('opening.adjust', () => { if (!reason.trim()) throw new Error('Explain the opening balance correction.'); return { plotNo: plot.plotNo, openingReceivedCheque: number(cheque, 'Opening cheque receipts', { money: true }), openingReceivedCash: number(cash, 'Opening cash receipts', { money: true }), reason: reason.trim() }; }); }}><Section title="Correct historical opening receipts" description="These are the earlier totals whose individual payment dates are unavailable. Enter corrected totals, not an additional payment. Existing itemized entries remain separate."><div className="pw-grid"><Field label="Opening cheque / bank receipts (₹)"><input type="number" step="0.01" required value={cheque} onChange={event => setCheque(event.target.value)} /></Field><Field label="Opening cash receipts (₹)"><input type="number" step="0.01" required value={cash} onChange={event => setCash(event.target.value)} /></Field></div><Field label="Reason and supporting reference"><textarea rows="3" maxLength="1000" required value={reason} onChange={event => setReason(event.target.value)} /></Field></Section><FormActions busy={busy} error={error} onCancel={onCancel} label="Save opening correction" /></form>;
}

function LedgerConfiguration({ plot, mutate, saving, onDone, onCancel }) {
  const resale = plot.resaleData || {};
  const [form, setForm] = useState(() => ({ title: plot.payoutSubLedger?.title || '', buyer: resale.buyer || '', total: resale.total || 0, rate: resale.rate || 0, summaryNote: resale.summaryNote || '', jointAccountCheque: resale.jointAccountCheque || 0, dmbCash: resale.dmbCash || 0, note: plot.avinyaCrossAccount?.note || '', rows: (plot.avinyaCrossAccount?.rows || []).map(row => ({ ...row, id: row.id || uid('cross') })) }));
  const { submit, error, busy } = useSubmit(mutate, saving, onDone);
  const update = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const updateRow = (index, key, value) => setForm(previous => ({ ...previous, rows: previous.rows.map((row, at) => at === index ? { ...row, [key]: value } : row) }));
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit('ledger.configure', () => ({ plotNo: plot.plotNo, payoutSubLedger: { title: form.title }, resaleData: { buyer: form.buyer, total: number(form.total, 'Resale value', { nonnegative: true, money: true }), rate: number(form.rate, 'Resale rate', { nonnegative: true, money: true }), summaryNote: form.summaryNote, jointAccountCheque: number(form.jointAccountCheque, 'Resale cheque allocation', { money: true }), dmbCash: number(form.dmbCash, 'Resale cash allocation', { money: true }) }, avinyaCrossAccount: { note: form.note, rows: form.rows.map(row => { const chqBal = number(row.chqBal, 'Cross-account cheque balance', { money: true }); const cashBal = number(row.cashBal, 'Cross-account cash balance', { money: true }); if (!row.project.trim()) throw new Error('Each cross-account row needs a project name.'); return { id: row.id, project: row.project, chqBal, cashBal, totalBal: round(chqBal + cashBal), isTotal: Boolean(row.isTotal) }; }) } })); }}>
    <Section title="Separate-ledger details" description="These schedules remain outside the primary sale totals. Existing ledger entries are preserved."><Field label="Payout schedule title"><input maxLength="300" value={form.title} onChange={event => update('title', event.target.value)} /></Field><div className="pw-grid"><Field label="Resale buyer"><input maxLength="300" value={form.buyer} onChange={event => update('buyer', event.target.value)} /></Field><Field label="Resale value (₹)"><input type="number" min="0" step="0.01" required value={form.total} onChange={event => update('total', event.target.value)} /></Field><Field label="Resale rate per sq.ft (₹)"><input type="number" min="0" step="0.01" required value={form.rate} onChange={event => update('rate', event.target.value)} /></Field><Field label="Resale cheque allocation (₹)"><input type="number" step="0.01" required value={form.jointAccountCheque} onChange={event => update('jointAccountCheque', event.target.value)} /></Field><Field label="Resale cash allocation (₹)"><input type="number" step="0.01" required value={form.dmbCash} onChange={event => update('dmbCash', event.target.value)} /></Field></div><Field label="Resale summary note"><textarea rows="2" maxLength="2000" value={form.summaryNote} onChange={event => update('summaryNote', event.target.value)} /></Field></Section>
    <Section title="Cross-project reconciliation" description="Reconciliation rows are recorded separately and never become payment transactions."><Field label="Reconciliation note"><textarea rows="2" maxLength="2000" value={form.note} onChange={event => update('note', event.target.value)} /></Field>{form.rows.map((row, index) => <div className="pw-cross-row" key={row.id}><div className="pw-grid"><Field label={`Project ${index + 1}`}><input required maxLength="250" value={row.project} onChange={event => updateRow(index, 'project', event.target.value)} /></Field><Field label="Cheque balance (₹)"><input type="number" step="0.01" required value={row.chqBal} onChange={event => updateRow(index, 'chqBal', event.target.value)} /></Field><Field label="Cash balance (₹)"><input type="number" step="0.01" required value={row.cashBal} onChange={event => updateRow(index, 'cashBal', event.target.value)} /></Field><div className="pw-cross-total"><span>Total balance</span><Money value={Number(row.chqBal) + Number(row.cashBal)} /></div></div><div className="pw-actions"><label className="pw-check"><input type="checkbox" checked={Boolean(row.isTotal)} onChange={event => updateRow(index, 'isTotal', event.target.checked)} />Summary row</label><Button className="small" variant="danger" onClick={() => update('rows', form.rows.filter((_, at) => at !== index))}>Remove row</Button></div></div>)}<Button icon={Plus} onClick={() => update('rows', [...form.rows, { id: uid('cross'), project: '', chqBal: 0, cashBal: 0, totalBal: 0, isTotal: false }])}>Add reconciliation row</Button></Section>
    <FormActions busy={busy} error={error} onCancel={onCancel} label="Save ledger details" />
  </form>;
}

async function uploadData(file, kind) {
  if (!file) throw new Error('Choose a file to upload.');
  if (file.size > 2 * 1024 * 1024 || file.size < 1) throw new Error('Choose a nonempty file no larger than 2 MiB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ascii = (start, end) => String.fromCharCode(...bytes.slice(start, end));
  let mimeType = '';
  if (ascii(0, 5) === '%PDF-') mimeType = 'application/pdf';
  else if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) mimeType = 'image/png';
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mimeType = 'image/jpeg';
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') mimeType = 'image/webp';
  if (!mimeType || (file.type && file.type !== mimeType)) throw new Error('The file must be a valid PDF, PNG, JPEG or WebP with matching file content.');
  const base64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('This file could not be read. Please select it again.')); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file); });
  return { mimeType, base64, kind };
}

function DocumentForm({ plot, kind, uploadEnabled, mutate, saving, onDone, onCancel }) {
  const [method, setMethod] = useState(uploadEnabled ? 'upload' : 'link');
  const [recordId] = useState(() => uid('doc'));
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState(null);
  const { submit, error, busy } = useSubmit(mutate, saving, onDone);
  return <form className="pw-form" onSubmit={event => { event.preventDefault(); submit(method === 'upload' ? 'document.upload' : 'document.link', async () => { if (!name.trim()) throw new Error('Give the attachment a name.'); if (method === 'upload') return { id: recordId, plotNo: plot.plotNo, name: name.trim(), ...await uploadData(file, kind) }; const checked = safeLink(url); if (!checked) throw new Error('Use a valid HTTPS document link.'); return { id: recordId, plotNo: plot.plotNo, name: name.trim(), url: checked, kind }; }); }}><Section title={kind === 'map' ? 'Attach plot drawing' : 'Attach document'} description={kind === 'map' ? 'A new drawing replaces the current map association. Existing Drive files are retained.' : 'Uploads are stored privately. Access to linked files follows their existing permissions.'}><div className="segmented pw-actions">{uploadEnabled && <button type="button" className={method === 'upload' ? 'active' : ''} onClick={() => setMethod('upload')} disabled={busy}>Upload private file</button>}<button type="button" className={method === 'link' ? 'active' : ''} onClick={() => setMethod('link')} disabled={busy}>Add existing link</button></div><Field label="Attachment name"><input required maxLength="250" value={name} onChange={event => setName(event.target.value)} /></Field>{method === 'upload' ? <Field label="Choose file" hint="PDF, PNG, JPEG or WebP · maximum 2 MiB"><input type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" disabled={busy} onChange={event => { const selected = event.target.files?.[0] || null; setFile(selected); if (selected && !name) setName(selected.name); }} /></Field> : <Field label="HTTPS link"><input type="url" required placeholder="https://…" maxLength="2000" value={url} onChange={event => setUrl(event.target.value)} /></Field>}{busy && <p role="status" className="text-muted">{method === 'upload' ? 'Uploading and saving the attachment. Please keep this form open…' : 'Saving link…'}</p>}</Section><FormActions busy={busy} error={error} onCancel={onCancel} label={method === 'upload' ? 'Upload and attach' : 'Save link'} /></form>;
}

function LedgerTable({ entries, onEdit, onVoid, showVoided }) {
  const visible = entries.filter(entry => showVoided || entry.status !== 'void');
  if (!visible.length) return <EmptyState icon={FileText} title="No itemized entries" description="Add a recorded payment when you have its date and amount." />;
  return <div className="table-wrap"><table className="data-table ledger-table pw-ledger-table"><thead><tr><th>Date</th><th>Mode / reference</th><th>Note</th><th className="numeric">Amount</th><th className="no-print">Actions</th></tr></thead><tbody>{visible.map(entry => <tr key={entry.id} className={entry.status === 'void' ? 'pw-void' : ''}><td>{dateLabel(entry)}{entry.status === 'void' && <span className="cell-secondary">Voided</span>}</td><td>{entry.mode === 'Cheque' ? 'Cheque / bank' : entry.mode}<span className="cell-secondary">{entry.reference || '—'}</span></td><td className="notes-cell">{entry.note || '—'}</td><td className={`numeric ${Number(entry.amount) < 0 ? 'negative' : ''}`}><Money value={entry.amount} /></td><td className="no-print">{entry.status !== 'void' && onEdit && <div className="pw-row-actions"><button className="icon-button" type="button" aria-label={`Correct payment ${entry.reference || entry.id}`} onClick={() => onEdit(entry)}><Pencil size={15} /></button><button className="icon-button danger" type="button" aria-label={`Void payment ${entry.reference || entry.id}`} onClick={() => onVoid(entry)}><X size={16} /></button></div>}</td></tr>)}</tbody></table></div>;
}

function PlotFacts({ plot, onEdit }) {
  return <div className="view-stack"><div className="pw-section-heading"><h3>Plot and buyer details</h3>{onEdit && <Button icon={Pencil} onClick={onEdit}>Edit details</Button>}</div><div className="facts-grid">{[['Buyer', plot.client.name], ['City', plot.client.city], ['Phone', plot.client.phone], ['Email', plot.client.email], ['Booking / registry date', plot.client.date ? dateLabel({ date: plot.client.date }) : ''], ['Address', plot.client.address], ['Layout', plot.layoutNo], ['Survey', plot.surveyNo], ['Plot type', plot.plotType], ['Reservation', plot.reservation], ['Area in sq.m', plot.areaSqM], ['Area in sq.ft', plot.areaSqFt]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{shown(value)}</strong></div>)}</div><div className="pw-grid">{DIRECTIONS.map(direction => <div className="note-card" key={direction}><h4>{direction[0].toUpperCase() + direction.slice(1)} boundary</h4><p>{shown(plot.dimensions?.[direction])}{plot.dimensions?.[direction] != null && ' m'}</p><p>{shown(plot.surroundings?.[direction]?.type)}{plot.surroundings?.[direction]?.detail && ` · ${plot.surroundings[direction].detail}`}</p></div>)}</div>{plot.client.notes && <div className="note-card"><h3>Notes / agreements</h3><p className="pw-preserve-lines">{plot.client.notes}</p></div>}</div>;
}

function savedPayment(plot, id) {
  return [...(plot.financials.paymentHistory || []), ...(plot.resaleData?.transactions || []), ...(plot.payoutSubLedger?.primaryEntries || []), ...(plot.payoutSubLedger?.secondaryEntries || [])].find(payment => payment.id === id);
}

function LatestSavedPayment({ plot, id }) {
  const entry = savedPayment(plot, id);
  if (!entry) return <p>This entry is no longer available.</p>;
  return <div className="facts-grid">{[['Date', dateLabel(entry)], ['Mode', entry.mode], ['Amount', currency(entry.amount)], ['Reference', entry.reference || '—'], ['Note', entry.note || '—'], ['Status', entry.status || 'active']].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>;
}

export function PlotWorkspace({ plot, mutate, saving, capabilities, revision, source, onClose }) {
  const [tab, setTab] = useState('payments');
  const [form, setForm] = useState(null);
  useDraftWarning(Boolean(form));
  const [discard, setDiscard] = useState(null);
  const [showVoided, setShowVoided] = useState(false);
  const canWrite = capabilities?.write === true && !plot.archived;
  const totals = plotTotals(plot);
  const history = plot.financials.paymentHistory || [];
  const documents = (plot.client.documents || []).filter(document => !document.archived);
  const map = documents.find(document => document.kind === 'map');
  const externalMapUrl = map?.fileId ? null : safeLink(map?.url || plot.plotMapUrl);
  const openForm = next => { setForm({ ...next, baseRevision: revision }); setDiscard(null); };
  const finish = () => { setForm(null); setDiscard(null); };
  const draftIsStale = Boolean(form && form.baseRevision !== revision);
  const latestPayment = form?.type === 'payment' && form.entry ? savedPayment(plot, form.entry.id) : null;
  const paymentUnavailable = Boolean(form?.type === 'payment' && form.entry && (!latestPayment || latestPayment.status === 'void'));
  const guardedMutate = (operation, payload) => {
    if (operation === 'payment.save' && paymentUnavailable) throw new Error('This payment is no longer available for correction. Close this form and review the current ledger.');
    if (form && form.baseRevision !== revision) throw new Error('The Sheet changed while this form was open. Review the latest saved values below before keeping your draft.');
    if (plot.archived && operation !== 'plot.archive') throw new Error('Restore this archived plot before changing its records.');
    return mutate(operation, payload);
  };
  const requestClose = () => { if (saving) return; if (form) setDiscard('workspace'); else onClose(); };
  const editPayment = (entry, ledger) => openForm({ type: 'payment', ledger, entry });
  const voidPayment = entry => openForm({ type: 'reason', title: 'Void this payment?', description: `Void ${currency(entry.amount)} recorded on ${dateLabel(entry)}${entry.reference ? ` (${entry.reference})` : ''}. The entry remains in history and is removed from active totals.`, operation: 'payment.void', payload: { id: entry.id, plotNo: plot.plotNo }, label: 'Void payment' });
  const common = { plot, mutate: guardedMutate, saving, onDone: finish, onCancel: () => setDiscard('form') };
  return <Modal title={`Plot #${plot.plotNo}`} subtitle={plot.client.name || 'Unallocated plot'} wide onClose={requestClose}>
    <div className="pw-workspace">
      {discard && <DiscardNotice onKeep={() => setDiscard(null)} onDiscard={() => discard === 'workspace' ? onClose() : finish()} />}
      {(draftIsStale || paymentUnavailable) && <div className="pw-conflict" role="alert"><h3>The Sheet changed while you were editing</h3><p>{paymentUnavailable ? 'This payment has been removed or voided. Your draft is retained for review, but it cannot be saved over the current ledger. Close this form and review the saved entries.' : 'Your draft is retained. Review the latest saved values before deciding whether to keep it.'}</p><details><summary>Latest saved record</summary><PlotFacts plot={plot} /><div className="pw-grid"><p>Negotiated value <Money value={totals.value} /></p><p>Recorded receipts <Money value={totals.received} /></p><p>Opening cheque <Money value={plot.financials.openingReceivedCheque || 0} /></p><p>Opening cash <Money value={plot.financials.openingReceivedCash || 0} /></p></div>{form.entry && <div className="note-card"><h4>Latest saved payment</h4><LatestSavedPayment plot={plot} id={form.entry.id} /></div>}</details><div className="pw-actions">{!paymentUnavailable && <Button onClick={() => setForm(previous => ({ ...previous, baseRevision: revision }))}>Reviewed — keep my draft</Button>}<Button variant="danger" onClick={finish}>Discard draft</Button></div></div>}
      {form ? <><div className="pw-actions"><Button icon={ArrowLeft} className="ghost" onClick={() => setDiscard('form')} disabled={saving}>Back to plot</Button></div>{form.type === 'record' && <PlotRecordForm {...common} />}{form.type === 'payment' && <PaymentForm {...common} ledger={form.ledger} entry={form.entry} blocked={paymentUnavailable} />}{form.type === 'opening' && <OpeningForm {...common} />}{form.type === 'ledgers' && <LedgerConfiguration {...common} />}{form.type === 'document' && <DocumentForm {...common} kind={form.kind} uploadEnabled={capabilities?.upload === true} />}{form.type === 'reason' && <ReasonForm {...common} {...form} />}</> : <>
        <div className="pw-section-heading"><div className="pw-actions"><StatusBadge status={plot.status} />{plot.archived && <span className="chip">Archived</span>}<span className="subtle">{plot.areaSqFt.toLocaleString('en-IN')} sq.ft</span></div><div className="pw-actions">{canWrite && <Button icon={Pencil} onClick={() => openForm({ type: 'record' })}>Edit plot</Button>}<Button icon={Printer} onClick={() => window.print()}>Print view</Button></div></div>
        {plot.archived && <div className="notice-strip"><Archive size={18} /><span>This plot is archived. Its balances and history are retained. Restore it to make changes.</span></div>}
        <div className="detail-summary"><div><span className="metric-label">Agreed value</span><strong className="metric-value"><Money value={totals.value} compact /></strong></div><div><span className="metric-label">Buyer receipts</span><strong className="metric-value"><Money value={totals.received} compact /></strong></div><div><span className="metric-label">Outstanding</span><strong className="metric-value"><Money value={totals.balance} compact /></strong></div></div>
        <div className="detail-tabs pw-actions" role="tablist" aria-label="Plot sections">{[['payments', 'Payments'], ['details', 'Plot & buyer'], ['ledgers', 'Separate ledgers'], ['documents', 'Documents & map']].map(([key, label]) => <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}>{label}</button>)}</div>
        {tab === 'payments' && <div className="view-stack"><div className="pw-opening"><div><span className="eyebrow">HISTORICAL OPENING RECEIPTS · UNDATED</span><h3><Money value={Number(plot.financials.openingReceivedCheque || 0) + Number(plot.financials.openingReceivedCash || 0)} /></h3><p>Cheque / bank <Money value={plot.financials.openingReceivedCheque || 0} /> · Cash <Money value={plot.financials.openingReceivedCash || 0} /></p><p className="text-muted">Earlier receipts are included in the total above. Individual dates are not supplied for this opening balance.</p></div>{canWrite && <Button className="small" onClick={() => openForm({ type: 'opening' })}>Correct opening balance</Button>}</div><div className="pw-section-heading"><div><h3>Itemized buyer receipts</h3><p className="text-muted">Active entries total <Money value={sum(history)} /> · opening balance + active entries = recorded receipts.</p></div>{canWrite && <Button variant="primary" icon={Plus} onClick={() => openForm({ type: 'payment', ledger: 'primary' })}>Record payment</Button>}</div><label className="pw-check no-print"><input type="checkbox" checked={showVoided} onChange={event => setShowVoided(event.target.checked)} />Show voided entries</label><LedgerTable entries={history} showVoided={showVoided} onEdit={canWrite ? entry => editPayment(entry, 'primary') : null} onVoid={voidPayment} /><div className="pw-grid"><div className="note-card"><h4>Cheque / bank allocation</h4><p>Expected <Money value={totals.expectedCheque} /></p><p>Received <Money value={totals.cheque} /></p><p>Balance <Money value={totals.chequeBalance} /></p></div><div className="note-card"><h4>Cash allocation</h4><p>Expected <Money value={totals.expectedCash} /></p><p>Received <Money value={totals.cash} /></p><p>Balance <Money value={totals.cashBalance} /></p></div></div></div>}
        {tab === 'details' && <PlotFacts plot={plot} onEdit={canWrite ? () => openForm({ type: 'record' }) : null} />}
        {tab === 'ledgers' && <div className="view-stack"><div className="pw-section-heading"><div><h3>Separate accounting schedules</h3><p className="text-muted">Resale, payouts and cross-project balances stay outside buyer receipts.</p></div>{canWrite && <Button icon={Pencil} onClick={() => openForm({ type: 'ledgers' })}>Edit ledger details</Button>}</div><label className="pw-check no-print"><input type="checkbox" checked={showVoided} onChange={event => setShowVoided(event.target.checked)} />Show voided entries</label>{[['resale', plot.resaleData?.transactions || []], ['payoutPrimary', plot.payoutSubLedger?.primaryEntries || []], ['payoutSecondary', plot.payoutSubLedger?.secondaryEntries || []]].map(([ledger, entries]) => <section className="pw-ledger-section" key={ledger}><div className="pw-section-heading"><div><h3>{LEDGERS[ledger]}</h3><p className="text-muted">Active total <Money value={sum(entries)} />{ledger.startsWith('payout') && plot.payoutSubLedger?.title && ` · ${plot.payoutSubLedger.title}`}</p></div>{canWrite && <Button icon={Plus} onClick={() => openForm({ type: 'payment', ledger })}>Add entry</Button>}</div>{ledger === 'resale' && <div className="note-card"><p>Buyer: {plot.resaleData?.buyer || 'Not recorded'} · Agreed value <Money value={plot.resaleData?.total || 0} /></p><p>Cheque allocation <Money value={plot.resaleData?.jointAccountCheque || 0} /> · Cash allocation <Money value={plot.resaleData?.dmbCash || 0} /></p>{plot.resaleData?.summaryNote && <p className="pw-preserve-lines">{plot.resaleData.summaryNote}</p>}</div>}<LedgerTable entries={entries} showVoided={showVoided} onEdit={canWrite ? entry => editPayment(entry, ledger) : null} onVoid={voidPayment} /></section>)}<section className="pw-ledger-section"><h3>Cross-project reconciliation</h3>{plot.avinyaCrossAccount?.note && <p className="pw-preserve-lines text-muted">{plot.avinyaCrossAccount.note}</p>}{plot.avinyaCrossAccount?.rows?.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Project / account</th><th className="numeric">Cheque balance</th><th className="numeric">Cash balance</th><th className="numeric">Total balance</th></tr></thead><tbody>{plot.avinyaCrossAccount.rows.map((row, index) => <tr key={row.id || index} className={row.isTotal ? 'pw-summary-row' : ''}><td>{row.project}</td><td className="numeric"><Money value={row.chqBal} /></td><td className="numeric"><Money value={row.cashBal} /></td><td className="numeric"><Money value={row.totalBal} /></td></tr>)}</tbody></table></div> : <p className="text-muted">No reconciliation rows recorded.</p>}</section>{Object.entries(plot.legacyColumns || {}).filter(([, value]) => value).map(([key, value]) => <details className="note-card" key={key}><summary>Preserved {key === 'payoutSubLedger' ? 'payout schedule' : key === 'resaleSchedule' ? 'resale schedule' : 'ledger content'}</summary><p className="pw-preserve-lines">{String(value)}</p></details>)}</div>}
        {tab === 'documents' && <div className="view-stack"><div className="pw-section-heading"><div><h3>Documents and plot drawing</h3><p className="text-muted">Uploaded files stay private; links retain their existing permissions.</p></div>{canWrite && <div className="pw-actions"><Button icon={MapPinned} onClick={() => openForm({ type: 'document', kind: 'map' })}>Attach drawing</Button><Button variant="primary" icon={Plus} onClick={() => openForm({ type: 'document', kind: 'document' })}>Attach document</Button></div>}</div>{(map?.fileId || externalMapUrl) && <div className="pw-map">{map?.fileId && map.mimeType?.startsWith('image/') ? <ManagedFileImage file={map} source={source} alt={`Drawing for plot ${plot.plotNo}`} /> : <MapPinned size={35} />}{map?.fileId ? <ManagedFileAction file={map} source={source} readyLabel="Download plot drawing" /> : <a href={externalMapUrl} target="_blank" rel="noopener noreferrer">Open plot drawing</a>}</div>}{!documents.length && <EmptyState icon={FileText} title="No attachments recorded" description="Attach a document or drawing to keep it with this plot." />}{documents.map(document => { const href = document.fileId ? null : safeLink(document.url); return <div className="pw-document" key={document.id}><FileText size={23} /><div><strong>{document.name}</strong><span className="cell-secondary">{document.kind === 'map' ? 'Plot drawing' : 'Document'} · {document.fileId ? 'Private upload' : 'External link'}</span></div><div className="pw-actions">{document.fileId ? <ManagedFileAction file={document} source={source} /> : href && <a className="button small" href={href} target="_blank" rel="noopener noreferrer"><Download size={15} />Open</a>}{canWrite && <button type="button" className="icon-button danger" aria-label={`Unlink ${document.name}`} onClick={() => openForm({ type: 'reason', title: 'Remove attachment link?', description: 'This removes the association from the plot. The underlying Drive file is retained.', operation: 'document.unlink', payload: { id: document.id, plotNo: plot.plotNo }, label: 'Remove link' })}><X size={17} /></button>}</div></div>; })}</div>}
        {capabilities?.write === true && <div className="pw-archive-row no-print"><span className="text-muted">{plot.archived ? 'Restore this plot to the active directory.' : 'Archive removes this plot from the default directory and retains its records.'}</span><Button icon={plot.archived ? RotateCcw : Archive} variant={plot.archived ? 'secondary' : 'ghost'} onClick={() => openForm({ type: 'reason', title: plot.archived ? 'Restore this plot?' : 'Archive this plot?', description: 'All financial history and attachments are retained.', operation: 'plot.archive', payload: { plotNo: plot.plotNo, archived: !plot.archived }, label: plot.archived ? 'Restore plot' : 'Archive plot' })}>{plot.archived ? 'Restore plot' : 'Archive plot'}</Button></div>}
      </>}
    </div>
  </Modal>;
}
