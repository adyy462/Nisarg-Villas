/**
 * Read-only adapter for the existing Plot Master A:T response.
 * No seed records, inferred transaction dates, writes, or legal-status inference.
 */
const MAX_ROWS = 5_000;
const MAX_CELL_LENGTH = 50_000;
const MAX_ITEMIZED_ENTRIES = 5_000;
const MONEY_COLUMNS = [
  [5, 'Rate per Sq.Ft'], [6, 'Total Negotiated Value'],
  [7, 'Expected Cheque'], [8, 'Expected Cash'],
  [9, 'Received Cheque'], [10, 'Received Cash'],
  [11, 'Total Received'], [12, 'Balance Cheque'],
  [13, 'Balance Cash'], [14, 'Total Outstanding Balance'],
];

function invalid(message, responseRow, column, code = 'INVALID_PLOT_DATA') {
  const location = responseRow ? 'Response row ' + responseRow + (column ? ', column ' + column : '') + ': ' : '';
  const error = new Error(location + message);
  error.code = code;
  error.responseRow = responseRow;
  error.column = column;
  throw error;
}

function textCell(value, responseRow, column) {
  if (value === '' || value === null || value === undefined) return '';
  if (typeof value !== 'string') invalid('Expected a text cell.', responseRow, column);
  if (value.length > MAX_CELL_LENGTH) invalid('Text exceeds the supported cell size.', responseRow, column);
  return value;
}

function finiteNumber(value, responseRow, column) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalid('Expected an unformatted finite number, including an explicit 0 when zero is intended. Read with UNFORMATTED_VALUE; currency text and blank numeric cells are not accepted.', responseRow, column);
  }
  return value;
}

function currencyNumber(value, responseRow, column) {
  const number = finiteNumber(value, responseRow, column);
  const scaled = number * 100;
  const paise = Math.round(scaled);
  const floatingPointTolerance = Math.max(1, Math.abs(scaled)) * Number.EPSILON * 4;
  if (!Number.isSafeInteger(paise) || Math.abs(scaled - paise) > floatingPointTolerance) {
    invalid('Currency must be within the safe numeric range and have at most two decimal places.', responseRow, column);
  }
  return number;
}

function paise(value) {
  return Math.round(value * 100);
}

function parseStoredArray(raw, responseRow, column, description) {
  if (!raw.trim().startsWith('[')) {
    invalid(description + ' uses an unsupported stored format. Preserve the original cell and migrate it to a validated JSON array before using it as itemized data; delimiter-separated text is not interpreted automatically.', responseRow, column, 'UNSUPPORTED_STORED_FORMAT');
  }
  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    invalid(description + ' is not valid JSON. Correct or explicitly migrate the original cell; it has not been replaced with an empty value.', responseRow, column, 'UNSUPPORTED_STORED_FORMAT');
  }
  if (!Array.isArray(result) || result.length > MAX_ITEMIZED_ENTRIES) {
    invalid(description + ' must be a bounded JSON array.', responseRow, column, 'UNSUPPORTED_STORED_FORMAT');
  }
  return result;
}

function plainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function documentsFromCell(raw, responseRow) {
  if (!raw.trim()) return [];
  return parseStoredArray(raw, responseRow, 'P', 'Documents').map((document) => {
    if (!plainRecord(document) || typeof document.name !== 'string' || !document.name.trim() || typeof document.url !== 'string') {
      invalid('Each document requires a nonempty name and URL.', responseRow, 'P', 'UNSUPPORTED_STORED_FORMAT');
    }
    let url;
    try {
      url = new URL(document.url);
    } catch {
      invalid('A saved document URL is invalid.', responseRow, 'P', 'UNSUPPORTED_STORED_FORMAT');
    }
    if (!['https:', 'http:'].includes(url.protocol)) {
      invalid('Saved document links must use HTTP or HTTPS.', responseRow, 'P', 'UNSUPPORTED_STORED_FORMAT');
    }
    return { ...document };
  });
}

function validCalendarDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function paymentsFromCell(raw, responseRow) {
  if (!raw.trim()) return null;
  const ids = new Set();
  return parseStoredArray(raw, responseRow, 'S', 'Itemized Payments').map((payment) => {
    if (!plainRecord(payment) || typeof payment.id !== 'string' || !payment.id.trim()) {
      invalid('Each payment requires its original, persisted string ID. IDs are not generated during reads.', responseRow, 'S', 'UNSUPPORTED_STORED_FORMAT');
    }
    if (ids.has(payment.id)) invalid('Duplicate payment ID in Itemized Payments.', responseRow, 'S');
    ids.add(payment.id);
    if (!['Cheque', 'Cash'].includes(payment.mode)) {
      invalid('Payment mode must be Cheque or Cash; unknown modes are not silently converted.', responseRow, 'S', 'UNSUPPORTED_STORED_FORMAT');
    }
    const amount = currencyNumber(payment.amount, responseRow, 'S');
    const date = textCell(payment.date, responseRow, 'S');
    if (date && !validCalendarDate(date)) invalid('Payment date must be a real YYYY-MM-DD calendar date or blank.', responseRow, 'S');
    return {
      ...payment,
      amount,
      date,
      dateLabel: textCell(payment.dateLabel, responseRow, 'S'),
      reference: textCell(payment.reference, responseRow, 'S'),
    };
  });
}

/**
 * Accept data rows returned by the legacy GET, without the header row.
 * Response positions are not claimed to be physical Sheet row numbers: the
 * legacy endpoint filters rows. Unknown structured content fails explicitly.
 */
export function normalizePlotRows(rows, { spreadsheetId = '', loadedAt = null } = {}) {
  if (!Array.isArray(rows)) invalid('Plot Master must be an array of data rows.');
  if (rows.length > MAX_ROWS) invalid('Plot Master exceeds the supported 5,000-row response size; use a paginated adapter before loading it.');
  if (typeof spreadsheetId !== 'string') invalid('spreadsheetId must be a string.');
  if (loadedAt !== null && (typeof loadedAt !== 'string' || !Number.isFinite(Date.parse(loadedAt)))) {
    invalid('loadedAt must be an ISO-compatible timestamp string or null.');
  }
  const warnings = [];
  const ids = new Set();
  let aggregateOnlyCount = 0;
  const plots = rows.map((input, index) => {
    const responseRow = index + 1;
    if (!Array.isArray(input) || input.length < 15 || input.length > 20) {
      invalid('Expected the A:T schema, with at least A:O present. Only blank trailing P:T cells may be omitted.', responseRow);
    }
    const row = Array.from({ length: 20 }, (_, cell) => input[cell] === undefined ? '' : input[cell]);
    const plotNo = finiteNumber(row[0], responseRow, 'A');
    if (!Number.isSafeInteger(plotNo) || plotNo < 1) invalid('Plot number must be a positive safe integer.', responseRow, 'A');
    if (ids.has(plotNo)) invalid('Duplicate plot number ' + plotNo + '; no rows were merged or discarded.', responseRow, 'A');
    ids.add(plotNo);
    const name = textCell(row[1], responseRow, 'B');
    const city = textCell(row[2], responseRow, 'C');
    const areaSqM = finiteNumber(row[3], responseRow, 'D');
    const areaSqFt = finiteNumber(row[4], responseRow, 'E');
    if (areaSqM < 0 || areaSqFt < 0) invalid('Plot areas cannot be negative.', responseRow, areaSqM < 0 ? 'D' : 'E');
    for (const [column] of MONEY_COLUMNS) currencyNumber(row[column], responseRow, String.fromCharCode(65 + column));
    const documentsRaw = textCell(row[15], responseRow, 'P');
    const payoutRaw = textCell(row[16], responseRow, 'Q');
    const resaleRaw = textCell(row[17], responseRow, 'R');
    const paymentsRaw = textCell(row[18], responseRow, 'S');
    const notes = textCell(row[19], responseRow, 'T');
    const documents = documentsFromCell(documentsRaw, responseRow);
    const parsedPayments = paymentsFromCell(paymentsRaw, responseRow);
    const paymentHistory = parsedPayments || [];
    let historyStatus = parsedPayments === null ? 'aggregate-only' : 'itemized';
    if (historyStatus === 'aggregate-only') aggregateOnlyCount += 1;
    else {
      const cheque = paymentHistory.filter(entry => entry.mode === 'Cheque').reduce((sum, entry) => sum + paise(entry.amount), 0);
      const cash = paymentHistory.filter(entry => entry.mode === 'Cash').reduce((sum, entry) => sum + paise(entry.amount), 0);
      if (cheque !== paise(row[9]) || cash !== paise(row[10])) {
        historyStatus = 'itemized-unreconciled';
        warnings.push('Plot ' + plotNo + ': saved itemized payments do not reconcile with J/K aggregate receipts. Aggregate receipts remain authoritative; no balancing entry was created.');
      }
    }
    const received = paise(row[9]) + paise(row[10]);
    const checks = [
      [11, received, 'Total Received (L) differs from J + K'],
      [12, paise(row[7]) - paise(row[9]), 'Balance Cheque (M) differs from H - J'],
      [13, paise(row[8]) - paise(row[10]), 'Balance Cash (N) differs from I - K'],
      [14, paise(row[6]) - received, 'Total Outstanding Balance (O) differs from G - J - K'],
    ];
    for (const [column, expected, message] of checks) {
      if (paise(row[column]) !== expected) warnings.push('Plot ' + plotNo + ': ' + message + '. Source values were retained for review; the Sheet was not changed.');
    }
    if (paise(row[7]) + paise(row[8]) !== paise(row[6])) {
      warnings.push('Plot ' + plotNo + ': expected cheque and cash allocations do not equal the negotiated value. The recorded values were preserved.');
    }
    if (payoutRaw || resaleRaw) {
      warnings.push('Plot ' + plotNo + ': separate Q/R ledger content is preserved as raw saved text and excluded from primary-sale receipts.');
    }
    const directions = ['north', 'south', 'east', 'west'];
    return {
      id: 'P' + plotNo,
      plotNo,
      layoutNo: 'Not recorded',
      status: 'Not recorded',
      plotType: 'Not recorded',
      reservation: 'Not recorded',
      surveyNo: 'Not recorded',
      areaSqM,
      areaSqFt,
      plotMapUrl: null,
      dimensions: Object.fromEntries(directions.map(direction => [direction, null])),
      surroundings: Object.fromEntries(directions.map(direction => [direction, { type: 'Not recorded', detail: '' }])),
      client: { name, city, phone: '', email: '', address: '', date: '', notes, documents },
      financials: {
        basePrice: row[5],
        ratePerSqFt: row[5],
        finalValue: row[6],
        expectedCheque: row[7],
        expectedCash: row[8],
        aggregateReceivedCheque: row[9],
        aggregateReceivedCash: row[10],
        recordedTotalReceived: row[11],
        recordedChequeBalance: row[12],
        recordedCashBalance: row[13],
        recordedTotalBalance: row[14],
        paymentHistory,
        historyStatus,
      },
      payoutSubLedger: null,
      resaleData: null,
      avinyaCrossAccount: null,
      legacyColumns: { payoutSubLedger: payoutRaw, resaleSchedule: resaleRaw },
      source: { spreadsheetId, sheetName: 'Plot Master', responseRow, loadedAt, readOnly: true },
    };
  });
  if (aggregateOnlyCount) {
    warnings.unshift(aggregateOnlyCount + ' Plot Master records contain aggregate receipts without stored itemized payment history. No payment dates or legacy transactions have been invented.');
  }
  if (!plots.length) warnings.push('Plot Master returned no data rows. No seed records were substituted.');
  return { plots, warnings };
}
