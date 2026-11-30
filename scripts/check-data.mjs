import assert from 'node:assert/strict';
import { normalizePlotRows } from '../src/sheet-adapter.js';
import { plotTotals, portfolioTotals, recomputePlot, dateLabel } from '../src/model.js';

const makeRow = (plotNo = 1, overrides = {}) => {
  const row = [plotNo, 'Example owner', 'Example city', 100, 1076.39, 10, 1000, 600, 400, 250.25, 100.15, 350.4, 349.75, 299.85, 649.6, '', '', '', '', ''];
  for (const [index, value] of Object.entries(overrides)) row[Number(index)] = value;
  return row;
};
let checks = 0;
function check(name, run) {
  run();
  checks += 1;
  console.log('PASS ' + name);
}
function rejects(rows, pattern) {
  assert.throws(() => normalizePlotRows(rows), pattern);
}

check('blank itemization preserves authoritative aggregate receipts and paise', () => {
  const row = makeRow();
  const before = JSON.stringify(row);
  const { plots, warnings } = normalizePlotRows([row], { spreadsheetId: 'synthetic', loadedAt: '2026-11-29T10:00:00Z' });
  const plot = plots[0];
  assert.equal(plot.financials.historyStatus, 'aggregate-only');
  assert.deepEqual(plot.financials.paymentHistory, []);
  assert.equal(plotTotals(plot).received, 350.4);
  assert.equal(plotTotals(plot).balance, 649.6);
  assert.equal(plot.financials.aggregateReceivedCheque, 250.25);
  assert.equal(plot.status, 'Not recorded');
  assert.equal(recomputePlot(plot).status, 'Not recorded');
  assert.equal(plot.client.date, '');
  assert.equal(JSON.stringify(row), before);
  assert.equal(warnings.length, 1);
});

check('negative aggregate receipts are retained, not discarded', () => {
  const { plots } = normalizePlotRows([makeRow(1, { 9: -0.1, 10: -0.2, 11: -0.3, 12: 600.1, 13: 400.2, 14: 1000.3 })]);
  assert.equal(plotTotals(plots[0]).received, -0.3);
  assert.equal(plotTotals(plots[0]).balance, 1000.3);
});

check('own-present zero aggregates override stale itemized history', () => {
  const plot = { financials: { finalValue: 1, expectedCheque: 1, expectedCash: 0, aggregateReceivedCheque: 0, aggregateReceivedCash: 0, paymentHistory: [{ mode: 'Cheque', amount: 999 }] } };
  assert.equal(plotTotals(plot).received, 0);
  assert.equal(plotTotals(plot).balance, 1);
});

check('voided payments remain auditable but cannot enter fallback receipt totals', () => {
  const plot = { id: 'P1', plotNo: 1, client: { name: 'Example' }, financials: { finalValue: 100, expectedCheque: 100, expectedCash: 0, paymentHistory: [{ id: 'active', mode: 'Cheque', amount: 10.25, status: 'active' }, { id: 'void', mode: 'Cheque', amount: 90, status: 'void' }] } };
  assert.equal(plotTotals(plot).received, 10.25);
  assert.equal(portfolioTotals([plot]).payments.length, 2);
});

check('aggregate totals never double-count matching detailed payments', () => {
  const payments = [{ id: 'payment-a', mode: 'Cheque', amount: 250.25, date: '', reference: 'One; two | three::four' }, { id: 'payment-b', mode: 'Cash', amount: 100.15 }];
  const { plots } = normalizePlotRows([makeRow(1, { 18: JSON.stringify(payments) })]);
  assert.equal(plots[0].financials.historyStatus, 'itemized');
  assert.equal(plotTotals(plots[0]).received, 350.4);
  assert.equal(plots[0].financials.paymentHistory[0].id, 'payment-a');
  assert.equal(plots[0].financials.paymentHistory[0].reference, payments[0].reference);
  assert.equal(plots[0].financials.paymentHistory[0].date, '');
  assert.equal(dateLabel(plots[0].financials.paymentHistory[0]), 'Undated');
});

check('partial itemization stays separate and produces a reconciliation warning', () => {
  const { plots, warnings } = normalizePlotRows([makeRow(1, { 18: JSON.stringify([{ id: 'partial', mode: 'Cheque', amount: 10 }]) })]);
  assert.equal(plots[0].financials.historyStatus, 'itemized-unreconciled');
  assert.equal(plotTotals(plots[0]).received, 350.4);
  assert.ok(warnings.some(warning => warning.includes('do not reconcile')));
});

check('explicit empty itemization is distinguishable from absent history', () => {
  const { plots } = normalizePlotRows([makeRow(1, { 9: 0, 10: 0, 11: 0, 12: 600, 13: 400, 14: 1000, 18: '[]' })]);
  assert.equal(plots[0].financials.historyStatus, 'itemized');
  assert.deepEqual(plots[0].financials.paymentHistory, []);
});

check('blank notes and documents stay blank without a fallback', () => {
  const { plots } = normalizePlotRows([makeRow(1, { 19: '' })]);
  assert.equal(plots[0].client.notes, '');
  assert.deepEqual(plots[0].client.documents, []);
  assert.equal(plots[0].resaleData, null);
});

check('trailing blank cells are padded; zero-value allocations are kept', () => {
  const row = makeRow(12, Object.fromEntries(Array.from({ length: 10 }, (_, index) => [index + 5, 0]))).slice(0, 15);
  const { plots } = normalizePlotRows([row]);
  assert.equal(plots.length, 1);
  assert.equal(plots[0].plotNo, 12);
  assert.equal(plotTotals(plots[0]).received, 0);
  assert.equal(plots[0].client.notes, '');
});

check('separate raw ledgers are preserved and excluded from primary receipts', () => {
  const { plots } = normalizePlotRows([makeRow(1, { 16: 'Payout::unknown|format', 17: '{"amount":999999}' })]);
  assert.equal(plots[0].legacyColumns.payoutSubLedger, 'Payout::unknown|format');
  assert.equal(plots[0].legacyColumns.resaleSchedule, '{"amount":999999}');
  assert.equal(plotTotals(plots[0]).received, 350.4);
});

check('no geographic test filters or hard-coded business rows', () => {
  const { plots } = normalizePlotRows([makeRow(1, { 2: 'Nagpur' })]);
  assert.equal(plots.length, 1);
  assert.equal(plots[0].client.city, 'Nagpur');
  assert.deepEqual(normalizePlotRows([]).plots, []);
});

check('duplicate plot and payment IDs fail explicitly', () => {
  rejects([makeRow(), makeRow()], /Duplicate plot/);
  rejects([makeRow(1, { 18: JSON.stringify([{ id: 'same', mode: 'Cash', amount: 1 }, { id: 'same', mode: 'Cash', amount: 2 }]) })], /Duplicate payment/);
});

check('future positive plot IDs are accepted without a fixed layout ceiling', () => {
  const { plots } = normalizePlotRows([makeRow(37)]);
  assert.equal(plots.length, 1);
  assert.equal(plots[0].plotNo, 37);
  assert.equal(plots[0].id, 'P37');
  for (const plotNo of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    rejects([makeRow(plotNo)], /positive safe integer/);
  }
});

check('wrong schemas and unsupported structured data fail without clearing', () => {
  rejects({ status: 'error' }, /array of data rows/);
  rejects([null], /A:T schema/);
  rejects([makeRow().slice(0, 14)], /A:T schema/);
  rejects([[...makeRow(), 'unexpected']], /A:T schema/);
  rejects([makeRow(1, { 18: 'Cheque|2026-11-29|10|legacy note' })], /unsupported stored format/);
  rejects([makeRow(1, { 18: '[invalid' })], /not valid JSON/);
  rejects([makeRow(1, { 15: 'file: https://example.com' })], /unsupported stored format/);
});

check('numeric validation rejects strings, nonfinite data, and sub-paise currency', () => {
  for (const value of ['1,000', '1000', '₹1000', '', null, NaN, Infinity, -Infinity, true]) {
    rejects([makeRow(1, { 9: value })], /unformatted finite number/);
  }
  rejects([makeRow(1, { 9: 0.001 })], /two decimal places/);
  rejects([makeRow(1, { 9: Number.MAX_SAFE_INTEGER })], /safe numeric range/);
  rejects([makeRow(1, { 3: -1 })], /cannot be negative/);
});

check('invalid or absent persisted payment identities and dates are not invented', () => {
  rejects([makeRow(1, { 18: JSON.stringify([{ mode: 'Cash', amount: 1 }]) })], /persisted string ID/);
  rejects([makeRow(1, { 18: JSON.stringify([{ id: 'bad-date', mode: 'Cash', amount: 1, date: '2026-02-30' }]) })], /real YYYY-MM-DD/);
  rejects([makeRow(1, { 18: JSON.stringify([{ id: 'bad-mode', mode: 'UPI', amount: 1 }]) })], /mode must be/);
});

check('portfolio totals are computed in paise across aggregate-only records', () => {
  const { plots } = normalizePlotRows([makeRow(1), makeRow(2)]);
  assert.equal(portfolioTotals(plots).received, 700.8);
  assert.equal(portfolioTotals(plots).balance, 1299.2);
  assert.equal(portfolioTotals(plots).counts['Not recorded'], 2);
  assert.deepEqual(portfolioTotals(plots).payments, []);
});

check('recorded inconsistent formula totals are retained and flagged', () => {
  const { plots, warnings } = normalizePlotRows([makeRow(1, { 11: 999 })]);
  assert.equal(plots[0].financials.recordedTotalReceived, 999);
  assert.equal(plotTotals(plots[0]).received, 350.4);
  assert.ok(warnings.some(warning => warning.includes('Total Received (L)')));
});

console.log('Completed ' + checks + ' anonymous adapter/model checks.');
