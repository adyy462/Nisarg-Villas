const numberFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
});
const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const compactFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const paymentDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const indiaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Kolkata',
});

const statuses = ['Sold', 'Booked', 'Available', 'On Hold', 'Reserved', 'Under Construction', 'Not recorded'];
const totalFields = ['value', 'expectedCheque', 'expectedCash', 'cheque', 'cash', 'received', 'balance', 'chequeBalance', 'cashBalance'];

function numeric(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function money(value) {
  return Math.round(numeric(value) * 100) / 100;
}

function sumMoney(items, pick) {
  return items.reduce((sum, item) => sum + Math.round(numeric(pick(item)) * 100), 0) / 100;
}

function aggregateTotals(plots) {
  const values = plots.map(plotTotals);
  const totals = Object.fromEntries(totalFields.map(field => [field, sumMoney(values, value => value[field])]));
  totals.percent = totals.value > 0 ? (totals.received / totals.value) * 100 : 0;
  return totals;
}

/** Format rupees without removing reversals, zero values, or paise. */
export function currency(value) {
  return rupeeFormatter.format(numeric(value));
}

/** Compact large amounts using the familiar Indian lakh/crore units. */
export function compactMoney(value) {
  const amount = numeric(value);
  const absolute = Math.abs(amount);
  const prefix = amount < 0 ? '-₹' : '₹';
  if (absolute >= 10_000_000) return `${prefix}${compactFormatter.format(absolute / 10_000_000)} Cr`;
  if (absolute >= 100_000) return `${prefix}${compactFormatter.format(absolute / 100_000)} L`;
  return `${prefix}${numberFormatter.format(absolute)}`;
}

/** Primary receipts only. Present Sheet aggregates include the itemized history. */
export function plotTotals(plot) {
  const financials = plot?.financials || {};
  const payments = Array.isArray(financials.paymentHistory) ? financials.paymentHistory.filter(payment => payment.status !== 'void') : [];
  const value = money(financials.finalValue);
  const expectedCheque = money(financials.expectedCheque);
  const expectedCash = money(financials.expectedCash);
  const cheque = Object.prototype.hasOwnProperty.call(financials, 'aggregateReceivedCheque')
    ? money(financials.aggregateReceivedCheque)
    : sumMoney(payments.filter(payment => payment.mode === 'Cheque'), payment => payment.amount);
  const cash = Object.prototype.hasOwnProperty.call(financials, 'aggregateReceivedCash')
    ? money(financials.aggregateReceivedCash)
    : sumMoney(payments.filter(payment => payment.mode === 'Cash'), payment => payment.amount);
  const received = sumMoney([cheque, cash], amount => amount);
  return {
    value,
    expectedCheque,
    expectedCash,
    cheque,
    cash,
    received,
    balance: money(value - received),
    chequeBalance: money(expectedCheque - cheque),
    cashBalance: money(expectedCash - cash),
    percent: value > 0 ? (received / value) * 100 : 0,
  };
}

/** Group only named financial sale records, preserving stable plot/payment IDs. */
export function groupBuyers(plots = []) {
  const groups = new Map();
  for (const plot of plots) {
    const name = String(plot.client?.name || '').trim();
    if (!name || numeric(plot.financials?.finalValue) <= 0) continue;
    const id = name.toUpperCase();
    if (!groups.has(id)) groups.set(id, { id, name, city: plot.client?.city || '', plots: [] });
    const group = groups.get(id);
    if (!group.city && plot.client?.city) group.city = plot.client.city;
    group.plots.push(plot);
  }
  return Array.from(groups.values(), group => ({
    ...group,
    plots: [...group.plots].sort((a, b) => numeric(a.plotNo) - numeric(b.plotNo)),
    totals: aggregateTotals(group.plots),
  }));
}

/** Entire portfolio, with a flattened primary ledger for transaction views. */
export function portfolioTotals(plots = []) {
  const counts = Object.fromEntries(statuses.map(status => [status, 0]));
  const payments = [];
  for (const plot of plots) {
    const status = plot.status || 'Not recorded';
    counts[status] = (counts[status] || 0) + 1;
    for (const payment of plot.financials?.paymentHistory || []) {
      payments.push({
        ...payment,
        plotId: plot.id,
        plotNo: plot.plotNo,
        clientName: plot.client?.name || '',
      });
    }
  }
  return {
    ...aggregateTotals(plots),
    financialCount: plots.filter(plot => numeric(plot.financials?.finalValue) > 0).length,
    clientCount: groupBuyers(plots).length,
    counts,
    totalPlots: plots.length,
    payments,
  };
}

/** Preserve recorded status; financial receipts do not establish legal sale status. */
export function recomputePlot(plot) {
  return plot;
}

/** Call only when creating a record, then store this ID unchanged. */
export function uid(prefix = 'tx') {
  const cryptoApi = globalThis.crypto;
  let value;
  if (typeof cryptoApi?.randomUUID === 'function') {
    value = cryptoApi.randomUUID();
  } else {
    const bytes = new Uint8Array(16);
    if (typeof cryptoApi?.getRandomValues === 'function') cryptoApi.getRandomValues(bytes);
    else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    value = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `${prefix}-${value}`;
}

/** Date inputs use the resort's Indian calendar day, regardless of device zone. */
export function localDate(now = new Date()) {
  const parts = Object.fromEntries(indiaDateFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Treat a YYYY-MM-DD date as a calendar date, never as a local-zone timestamp. */
export function dateLabel(entry) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(entry?.date || ''));
  if (match) {
    const [, year, month, day] = match.map(Number);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(0, 0, 0, 0);
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return paymentDateFormatter.format(date);
    }
  }
  return entry?.dateLabel || 'Undated';
}

export function statusClass(status) {
  const known = {
    Sold: 'sold',
    Booked: 'booked',
    Available: 'available',
    'On Hold': 'on-hold',
    Reserved: 'reserved',
    'Under Construction': 'under-construction',
  };
  return known[status] || 'unknown';
}
