// Generated from backend/engine.js. Run node scripts/build-apps-script.mjs after changes.
/* Shared, service-free business rules. Generated into Engine.gs for Apps Script. */
var NisargEngine = (() => {
  const TABLE_KEYS = ['plotDetails', 'transactions', 'enquiries', 'expenditures', 'documents'];
  const DIRECTIONS = ['north', 'south', 'east', 'west'];
  const STATUSES = ['Not recorded', 'Available', 'On Hold', 'Booked', 'Sold', 'Reserved', 'Under Construction'];
  const LEDGERS = ['primary', 'resale', 'payoutPrimary', 'payoutSecondary'];
  const ENQUIRY_STATUSES = ['New', 'Contacted', 'Site Visit', 'Negotiation', 'Booked', 'Closed'];
  const GROUPS = ['Development & Infra', 'Acquisition & Land', 'Government Fees', 'Marketing', 'Administrative', 'Capital & Funding', 'Other'];
  const MAX_PAISE = 100000000000000;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const clone = value => JSON.parse(JSON.stringify(value));
  function fail(code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
  }
  function object(value, allowed, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_REQUEST', label + ' must be an object.');
    Object.keys(value).forEach(key => {
      if (allowed.indexOf(key) < 0) fail('INVALID_REQUEST', label + ' contains an unsupported field: ' + key);
    });
    return value;
  }
  function text(value, label, max = 4000, required = false) {
    if (value === undefined && !required) return '';
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) fail('INVALID_REQUEST', label + ' must be text of at most ' + max + ' characters.');
    if (required && !value.trim()) fail('INVALID_REQUEST', label + ' is required.');
    return value;
  }
  function id(value, label = 'ID') {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail('INVALID_REQUEST', label + ' must be a stable ID containing letters, digits, underscores, or hyphens.');
    return value;
  }
  function plotNumber(value) {
    if (!Number.isSafeInteger(value) || value <= 0) fail('INVALID_REQUEST', 'Plot number must be a positive safe integer.');
    return value;
  }
  function finite(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('INVALID_REQUEST', label + ' must be a finite unformatted number.');
    return value;
  }
  function paise(value, label = 'Amount') {
    finite(value, label);
    const scaled = value * 100;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded) || Math.abs(rounded) > MAX_PAISE || Math.abs(scaled - rounded) > Math.max(1, Math.abs(scaled)) * Number.EPSILON * 4) {
      fail('INVALID_REQUEST', label + ' must have at most two decimal places and be within the supported currency range.');
    }
    return rounded;
  }
  function safeSum(values) {
    const sum = values.reduce((total, value) => total + value, 0);
    if (!Number.isSafeInteger(sum) || Math.abs(sum) > MAX_PAISE) fail('INVALID_REQUEST', 'The resulting total exceeds the supported currency range.');
    return sum;
  }
  function money(value, label) { return paise(value, label) / 100; }
  function nonnegative(value, label) {
    const result = finite(value, label);
    if (result < 0 || result > 1000000000000) fail('INVALID_REQUEST', label + ' must be nonnegative and within the supported range.');
    return result;
  }
  function choice(value, values, label) {
    if (values.indexOf(value) < 0) fail('INVALID_REQUEST', label + ' is not supported.');
    return value;
  }
  function date(value, label, optional = false) {
    if (optional && (value === '' || value === undefined)) return '';
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('INVALID_REQUEST', label + ' must be YYYY-MM-DD.');
    const parts = value.split('-').map(Number);
    const parsed = new Date(0);
    parsed.setUTCFullYear(parts[0], parts[1] - 1, parts[2]);
    parsed.setUTCHours(0, 0, 0, 0);
    if (parts[0] < 1900 || parsed.getUTCFullYear() !== parts[0] || parsed.getUTCMonth() !== parts[1] - 1 || parsed.getUTCDate() !== parts[2]) fail('INVALID_REQUEST', label + ' is not a valid calendar date.');
    return value;
  }
  function reason(value) { return text(value, 'Reason', 1000, true); }
  function https(value) {
    const url = text(value, 'Document URL', 2048, true);
    if (!/^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::\d{1,5})?(?:[/?#][^\s]*)?$/.test(url) || /[\s\\]/.test(url)) fail('INVALID_REQUEST', 'Document URL must be an HTTPS link without credentials or whitespace.');
    return url;
  }
  function dimensions(value) {
    object(value, DIRECTIONS, 'Dimensions');
    const output = {};
    Object.keys(value).forEach(key => { output[key] = value[key] === null ? null : nonnegative(value[key], key + ' dimension'); });
    return output;
  }
  function surroundings(value) {
    object(value, DIRECTIONS, 'Surroundings');
    const output = {};
    Object.keys(value).forEach(key => {
      object(value[key], ['type', 'detail'], key + ' boundary');
      output[key] = { type: text(value[key].type, 'Boundary type', 80), detail: text(value[key].detail, 'Boundary detail', 300) };
    });
    return output;
  }
  function decodeBase64(value) {
    if (typeof value !== 'string' || value.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) fail('INVALID_REQUEST', 'Upload must contain valid raw base64 and be at most 2 MiB.');
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const bytes = [];
    for (let i = 0; i < value.length; i += 4) {
      const n = (alphabet.indexOf(value[i]) << 18) | (alphabet.indexOf(value[i + 1]) << 12) | ((value[i + 2] === '=' ? 0 : alphabet.indexOf(value[i + 2])) << 6) | (value[i + 3] === '=' ? 0 : alphabet.indexOf(value[i + 3]));
      bytes.push((n >> 16) & 255);
      if (value[i + 2] !== '=') bytes.push((n >> 8) & 255);
      if (value[i + 3] !== '=') bytes.push(n & 255);
    }
    if (!bytes.length || bytes.length > MAX_FILE_BYTES) fail('INVALID_REQUEST', 'Upload must contain a nonempty file of at most 2 MiB.');
    return bytes;
  }
  function validateFile(payload) {
    const mime = choice(payload.mimeType, ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], 'File type');
    const name = text(payload.name, 'File name', 200, true);
    if (/[\/\\]/.test(name)) fail('INVALID_REQUEST', 'File name cannot contain directory separators.');
    const bytes = decodeBase64(payload.base64);
    const starts = signature => signature.every((value, index) => bytes[index] === value);
    const matches = mime === 'application/pdf' ? starts([37, 80, 68, 70, 45])
      : mime === 'image/png' ? starts([137, 80, 78, 71, 13, 10, 26, 10])
        : mime === 'image/jpeg' ? starts([255, 216, 255])
          : starts([82, 73, 70, 70]) && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
    if (!matches) fail('INVALID_REQUEST', 'File content does not match the selected PDF/image MIME type.');
    if (payload.kind === 'map' && mime === 'application/pdf') fail('INVALID_REQUEST', 'A plot map upload must be PNG, JPEG, or WebP.');
    return { name, mimeType: mime, bytes, size: bytes.length };
  }
  function validateCrossAccount(value) {
    object(value, ['note', 'rows'], 'Cross-account configuration');
    if (!Array.isArray(value.rows) || value.rows.length > 100) fail('INVALID_REQUEST', 'Cross-account rows must be an array of at most 100 rows.');
    const ids = new Set();
    const rows = value.rows.map(row => {
      object(row, ['id', 'project', 'chqBal', 'cashBal', 'totalBal', 'isTotal'], 'Cross-account row');
      const rowId = id(row.id, 'Cross-account row ID');
      if (ids.has(rowId)) fail('INVALID_REQUEST', 'Cross-account row IDs must be unique.');
      ids.add(rowId);
      const chqBal = money(row.chqBal, 'Cheque balance');
      const cashBal = money(row.cashBal, 'Cash balance');
      const totalBal = money(row.totalBal, 'Total balance');
      if (paise(totalBal) !== safeSum([paise(chqBal), paise(cashBal)])) fail('INVALID_REQUEST', 'Cross-account total must equal cheque plus cash.');
      if (row.isTotal !== undefined && typeof row.isTotal !== 'boolean') fail('INVALID_REQUEST', 'Cross-account isTotal must be boolean.');
      return { id: rowId, project: text(row.project, 'Project', 200, true), chqBal, cashBal, totalBal, isTotal: !!row.isTotal };
    });
    const totals = rows.filter(row => row.isTotal);
    if (totals.length > 1) fail('INVALID_REQUEST', 'Only one cross-account total row is allowed.');
    if (totals.length) {
      ['chqBal', 'cashBal'].forEach(field => {
        if (paise(totals[0][field]) !== safeSum(rows.filter(row => !row.isTotal).map(row => paise(row[field])))) fail('INVALID_REQUEST', 'Cross-account total row must match its detail rows.');
      });
    }
    return { note: text(value.note, 'Cross-account note'), rows };
  }
  function validatePayload(operation, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_REQUEST', 'Operation payload must be an object.');
    const p = clone(input);
    switch (operation) {
      case 'plot.create':
      case 'plot.update': {
        object(p, ['plotNo', 'areaSqM', 'areaSqFt', 'layoutNo', 'surveyNo', 'status', 'plotType', 'reservation', 'dimensions', 'surroundings', 'client', 'financials'], 'Plot');
        plotNumber(p.plotNo);
        ['areaSqM', 'areaSqFt'].forEach(key => { if (own(p, key)) p[key] = nonnegative(p[key], key); });
        ['layoutNo', 'surveyNo', 'plotType', 'reservation'].forEach(key => { if (own(p, key)) p[key] = text(p[key], key, 200); });
        if (own(p, 'status')) choice(p.status, STATUSES, 'Status');
        if (own(p, 'dimensions')) p.dimensions = dimensions(p.dimensions);
        if (own(p, 'surroundings')) p.surroundings = surroundings(p.surroundings);
        if (own(p, 'client')) {
          object(p.client, ['name', 'city', 'phone', 'email', 'address', 'date', 'notes'], 'Client');
          Object.keys(p.client).forEach(key => {
            p.client[key] = key === 'date' ? date(p.client[key], 'Client date', true) : text(p.client[key], 'Client ' + key, key === 'notes' ? 4000 : key === 'address' ? 1000 : 300);
          });
        }
        if (own(p, 'financials')) {
          object(p.financials, ['ratePerSqFt', 'finalValue', 'expectedCheque', 'expectedCash'], 'Financials');
          Object.keys(p.financials).forEach(key => {
            p.financials[key] = money(p.financials[key], key);
            if (p.financials[key] < 0) fail('INVALID_REQUEST', key + ' cannot be negative.');
          });
        }
        return p;
      }
      case 'plot.archive':
        object(p, ['plotNo', 'archived', 'reason'], 'Archive');
        plotNumber(p.plotNo); reason(p.reason);
        if (typeof p.archived !== 'boolean') fail('INVALID_REQUEST', 'archived must be boolean.');
        return p;
      case 'payment.save':
        object(p, ['id', 'plotNo', 'ledger', 'date', 'mode', 'amount', 'reference', 'note', 'reason'], 'Payment');
        id(p.id); plotNumber(p.plotNo); choice(p.ledger, LEDGERS, 'Ledger'); date(p.date, 'Payment date'); choice(p.mode, ['Cash', 'Cheque'], 'Payment mode');
        p.amount = money(p.amount, 'Payment amount');
        if (!p.amount) fail('INVALID_REQUEST', 'Payment amount must be nonzero; reversals may be negative.');
        p.reference = text(p.reference, 'Payment reference', 1000);
        p.note = text(p.note, 'Payment note', 2000);
        if (own(p, 'reason')) reason(p.reason);
        return p;
      case 'payment.void':
        object(p, ['id', 'plotNo', 'reason'], 'Payment void'); id(p.id); plotNumber(p.plotNo); reason(p.reason); return p;
      case 'opening.adjust':
        object(p, ['plotNo', 'openingReceivedCheque', 'openingReceivedCash', 'reason'], 'Opening balance');
        plotNumber(p.plotNo); reason(p.reason);
        p.openingReceivedCheque = money(p.openingReceivedCheque, 'Opening cheque');
        p.openingReceivedCash = money(p.openingReceivedCash, 'Opening cash');
        return p;
      case 'ledger.configure':
        object(p, ['plotNo', 'payoutSubLedger', 'resaleData', 'avinyaCrossAccount'], 'Ledger configuration'); plotNumber(p.plotNo);
        if (own(p, 'payoutSubLedger')) {
          object(p.payoutSubLedger, ['title'], 'Payout configuration');
          p.payoutSubLedger = { title: text(p.payoutSubLedger.title, 'Payout title', 300, true) };
        }
        if (own(p, 'resaleData')) {
          object(p.resaleData, ['buyer', 'total', 'rate', 'summaryNote', 'jointAccountCheque', 'dmbCash'], 'Resale configuration');
          p.resaleData.buyer = text(p.resaleData.buyer, 'Resale buyer', 300);
          p.resaleData.summaryNote = text(p.resaleData.summaryNote, 'Resale note', 2000);
          ['total', 'rate', 'jointAccountCheque', 'dmbCash'].forEach(key => {
            p.resaleData[key] = money(p.resaleData[key], 'Resale ' + key);
            if (p.resaleData[key] < 0) fail('INVALID_REQUEST', 'Resale allocation cannot be negative.');
          });
        }
        if (own(p, 'avinyaCrossAccount')) p.avinyaCrossAccount = validateCrossAccount(p.avinyaCrossAccount);
        return p;
      case 'enquiry.save':
        object(p, ['id', 'date', 'name', 'phone', 'interestedPlot', 'requirements', 'status', 'followUpDate', 'notes'], 'Enquiry');
        id(p.id); date(p.date, 'Enquiry date');
        p.name = text(p.name, 'Enquiry name', 300, true);
        p.phone = text(p.phone, 'Phone', 80);
        p.interestedPlot = text(p.interestedPlot, 'Interested plot', 30);
        if (p.interestedPlot && (!/^\d+$/.test(p.interestedPlot) || !Number.isSafeInteger(Number(p.interestedPlot)) || Number(p.interestedPlot) <= 0)) fail('INVALID_REQUEST', 'Interested plot must be blank or a positive plot number.');
        p.requirements = text(p.requirements, 'Requirements', 4000);
        choice(p.status, ENQUIRY_STATUSES, 'Enquiry status');
        p.followUpDate = date(p.followUpDate, 'Follow-up date', true);
        p.notes = text(p.notes, 'Enquiry notes', 4000);
        return p;
      case 'enquiry.archive':
        object(p, ['id', 'archived', 'reason'], 'Enquiry archive'); id(p.id); reason(p.reason);
        if (typeof p.archived !== 'boolean') fail('INVALID_REQUEST', 'archived must be boolean.');
        return p;
      case 'expenditure.save':
        object(p, ['id', 'date', 'particulars', 'group', 'division', 'received', 'expended', 'reason'], 'Cash flow');
        id(p.id); date(p.date, 'Cash-flow date');
        p.particulars = text(p.particulars, 'Particulars', 1000, true);
        p.division = text(p.division, 'Division', 200);
        choice(p.group, GROUPS, 'Cash-flow group');
        p.received = money(p.received, 'Cash-flow received');
        p.expended = money(p.expended, 'Cash-flow expended');
        if (p.received < 0 || p.expended < 0 || (p.received > 0) === (p.expended > 0)) fail('INVALID_REQUEST', 'Cash flow must have exactly one positive side and no negative amounts.');
        if (own(p, 'reason')) reason(p.reason);
        return p;
      case 'expenditure.void':
        object(p, ['id', 'reason'], 'Cash-flow void'); id(p.id); reason(p.reason); return p;
      case 'document.link':
        object(p, ['id', 'plotNo', 'name', 'url', 'kind'], 'Document link');
        id(p.id); plotNumber(p.plotNo); text(p.name, 'Document name', 200, true); https(p.url); choice(p.kind, ['document', 'map'], 'Document kind'); return p;
      case 'document.unlink':
        object(p, ['id', 'plotNo', 'reason'], 'Document unlink'); id(p.id); plotNumber(p.plotNo); reason(p.reason); return p;
      case 'document.upload':
        object(p, ['id', 'plotNo', 'name', 'mimeType', 'base64', 'kind'], 'Upload');
        id(p.id); plotNumber(p.plotNo); choice(p.kind, ['document', 'map'], 'Document kind'); validateFile(p); return p;
      default: fail('INVALID_REQUEST', 'Unsupported operation.');
    }
  }
  function defaultDetails(plotNo, now) {
    return {
      id: 'P' + plotNo, plotNo, openingReceivedCheque: 0, openingReceivedCash: 0, archived: false,
      layoutNo: 'Not recorded', surveyNo: 'Not recorded', status: 'Not recorded', plotType: 'Not recorded', reservation: 'Not recorded',
      dimensions: Object.fromEntries(DIRECTIONS.map(key => [key, null])),
      surroundings: Object.fromEntries(DIRECTIONS.map(key => [key, { type: 'Not recorded', detail: '' }])),
      client: { phone: '', email: '', address: '', date: '' },
      payoutSubLedger: null, resaleData: null, avinyaCrossAccount: null, createdAt: now, updatedAt: now,
    };
  }
  function validateRows(rows) {
    if (!Array.isArray(rows) || rows.length > 5000) fail('INVALID_STATE', 'Plot Master must contain at most 5,000 valid rows.');
    const ids = new Set();
    rows.forEach(row => {
      if (!Array.isArray(row) || row.length !== 20) fail('INVALID_STATE', 'Plot Master must use the exact A:T schema.');
      plotNumber(row[0]);
      if (ids.has(row[0])) fail('INVALID_STATE', 'Duplicate plot number in Plot Master.');
      ids.add(row[0]);
      text(row[1], 'Recorded client name', 300); text(row[2], 'Recorded city', 300);
      nonnegative(row[3], 'Recorded area sq.m'); nonnegative(row[4], 'Recorded area sq.ft');
      for (let c = 5; c <= 14; c += 1) money(row[c], 'Recorded column ' + String.fromCharCode(65 + c));
      for (let c = 15; c <= 19; c += 1) text(row[c], 'Recorded text cell', 50000);
    });
  }
  function validateSnapshot(snapshot, allowMissingDetails = false) {
    validateRows(snapshot.plots);
    const plotIds = new Set(snapshot.plots.map(row => row[0]));
    TABLE_KEYS.forEach(key => {
      if (!Array.isArray(snapshot[key]) || snapshot[key].length > 50000) fail('INVALID_STATE', 'Invalid app table: ' + key);
      const ids = new Set();
      snapshot[key].forEach(record => {
        if (!record || typeof record !== 'object' || Array.isArray(record)) fail('INVALID_STATE', 'Invalid record in ' + key);
        id(record.id, key + ' ID');
        if (ids.has(record.id)) fail('INVALID_STATE', 'Duplicate ID in ' + key);
        ids.add(record.id);
      });
    });
    snapshot.plotDetails.forEach(record => {
      if (record.id !== 'P' + record.plotNo || !plotIds.has(record.plotNo)) fail('INVALID_STATE', 'Plot metadata refers to an unknown plot.');
      money(record.openingReceivedCheque, 'Opening cheque'); money(record.openingReceivedCash, 'Opening cash');
      choice(record.status, STATUSES, 'Recorded status');
      if (typeof record.archived !== 'boolean') fail('INVALID_STATE', 'Recorded archive state is invalid.');
      dimensions(record.dimensions); surroundings(record.surroundings);
    });
    if (!allowMissingDetails && snapshot.plots.some(row => !snapshot.plotDetails.some(detail => detail.plotNo === row[0]))) fail('SETUP_REQUIRED', 'A plot is missing its captured opening balances. Run additive setup before enabling edits.');
    snapshot.transactions.forEach(record => {
      if (!plotIds.has(record.plotNo)) fail('INVALID_STATE', 'A payment refers to an unknown plot.');
      choice(record.ledger, LEDGERS, 'Recorded ledger'); choice(record.mode, ['Cheque', 'Cash'], 'Recorded payment mode');
      date(record.date, 'Recorded payment date'); money(record.amount, 'Recorded payment amount');
      if (!record.amount) fail('INVALID_STATE', 'Recorded payment amount cannot be zero.');
      choice(record.status, ['active', 'void'], 'Recorded payment status');
      text(record.reference, 'Recorded payment reference', 1000); text(record.note, 'Recorded payment note', 2000);
    });
    snapshot.enquiries.forEach(record => {
      const fields = {};
      ['id', 'date', 'name', 'phone', 'interestedPlot', 'requirements', 'status', 'followUpDate', 'notes'].forEach(key => { fields[key] = record[key]; });
      validatePayload('enquiry.save', fields);
      if (typeof record.archived !== 'boolean') fail('INVALID_STATE', 'Recorded enquiry archive state is invalid.');
    });
    snapshot.expenditures.forEach(record => {
      const fields = {};
      ['id', 'date', 'particulars', 'group', 'division', 'received', 'expended'].forEach(key => { fields[key] = record[key]; });
      validatePayload('expenditure.save', fields); choice(record.status, ['active', 'void'], 'Recorded cash-flow status');
    });
    snapshot.documents.forEach(record => {
      if (!plotIds.has(record.plotNo)) fail('INVALID_STATE', 'A document refers to an unknown plot.');
      text(record.name, 'Recorded document name', 200, true); https(record.url); choice(record.kind, ['document', 'map'], 'Recorded document kind');
      if (typeof record.archived !== 'boolean') fail('INVALID_STATE', 'Recorded document archive state is invalid.');
      if (record.fileId && !/^[A-Za-z0-9_-]{10,200}$/.test(record.fileId)) fail('INVALID_STATE', 'Recorded file ID is invalid.');
    });
    return snapshot;
  }
  function primaryTotals(snapshot, plotNo) {
    const details = snapshot.plotDetails.find(item => item.plotNo === plotNo);
    if (!details) fail('SETUP_REQUIRED', 'Opening balances have not been initialized.');
    const entries = snapshot.transactions.filter(item => item.plotNo === plotNo && item.ledger === 'primary' && item.status === 'active');
    return {
      cheque: safeSum([paise(details.openingReceivedCheque)].concat(entries.filter(item => item.mode === 'Cheque').map(item => paise(item.amount)))) / 100,
      cash: safeSum([paise(details.openingReceivedCash)].concat(entries.filter(item => item.mode === 'Cash').map(item => paise(item.amount)))) / 100,
    };
  }
  function discrepancies(snapshot) {
    return snapshot.plots.filter(row => {
      const total = primaryTotals(snapshot, row[0]);
      return paise(row[9]) !== paise(total.cheque) || paise(row[10]) !== paise(total.cash);
    }).map(row => row[0]);
  }
  function requireReconciled(snapshot, onlyPlot) {
    const different = discrepancies(snapshot).filter(plotNo => onlyPlot === undefined || plotNo === onlyPlot);
    if (different.length) fail('RECONCILIATION_REQUIRED', 'Recorded receipts differ from opening balances plus app payments for plot(s) ' + different.join(', ') + '. Review them before saving.');
  }
  function initialize(input, now) {
    const snapshot = clone(input);
    validateSnapshot(snapshot, true);
    snapshot.plots.forEach(row => {
      if (snapshot.plotDetails.some(item => item.plotNo === row[0])) return;
      let existing = [];
      if (row[18].trim()) {
        try { existing = JSON.parse(row[18]); } catch { fail('MIGRATION_REQUIRED', 'Existing itemized payments must be reviewed and converted to validated JSON before setup. Nothing has been overwritten.'); }
        if (!Array.isArray(existing)) fail('MIGRATION_REQUIRED', 'Existing itemized payments must be a JSON array.');
        existing.forEach(entry => {
          const payment = validatePayload('payment.save', { id: entry.id, plotNo: row[0], ledger: 'primary', date: entry.date, mode: entry.mode, amount: entry.amount, reference: entry.reference || '', note: entry.note || '' });
          const prior = snapshot.transactions.find(item => item.id === payment.id);
          if (prior) fail('MIGRATION_REQUIRED', 'A persisted initial payment ID conflicts with an app record.');
          snapshot.transactions.push({ ...payment, status: 'active', createdAt: now, updatedAt: now, provenance: 'existing-itemized-cell' });
        });
      }
      if (row[15].trim()) {
        let documents;
        try { documents = JSON.parse(row[15]); } catch { fail('MIGRATION_REQUIRED', 'Existing document cells require an explicit JSON migration before setup.'); }
        if (!Array.isArray(documents)) fail('MIGRATION_REQUIRED', 'Existing documents must be a JSON array.');
        documents.forEach(document => {
          const value = validatePayload('document.link', { id: document.id, plotNo: row[0], name: document.name, url: document.url, kind: document.kind || 'document' });
          if (snapshot.documents.some(item => item.id === value.id)) fail('MIGRATION_REQUIRED', 'A persisted initial document ID conflicts with an app record.');
          snapshot.documents.push({ ...value, fileId: '', mimeType: '', archived: false, createdAt: now, updatedAt: now });
        });
      }
      const active = snapshot.transactions.filter(item => item.plotNo === row[0] && item.ledger === 'primary' && item.status === 'active');
      const detail = defaultDetails(row[0], now);
      detail.openingReceivedCheque = safeSum([paise(row[9]), -safeSum(active.filter(item => item.mode === 'Cheque').map(item => paise(item.amount)))]) / 100;
      detail.openingReceivedCash = safeSum([paise(row[10]), -safeSum(active.filter(item => item.mode === 'Cash').map(item => paise(item.amount)))]) / 100;
      snapshot.plotDetails.push(detail);
    });
    validateSnapshot(snapshot);
    requireReconciled(snapshot);
    return snapshot;
  }
  function updatePrimaryRow(snapshot, plotNo) {
    const row = snapshot.plots.find(item => item[0] === plotNo);
    const totals = primaryTotals(snapshot, plotNo);
    row[9] = totals.cheque; row[10] = totals.cash;
    row[11] = safeSum([paise(row[9]), paise(row[10])]) / 100;
    row[12] = safeSum([paise(row[7]), -paise(row[9])]) / 100;
    row[13] = safeSum([paise(row[8]), -paise(row[10])]) / 100;
    row[14] = safeSum([paise(row[6]), -paise(row[11])]) / 100;
  }
  function syncDocumentCell(snapshot, plotNo) {
    const records = snapshot.documents.filter(record => record.plotNo === plotNo && !record.archived).map(record => ({
      id: record.id, name: record.name, url: record.url, fileId: record.fileId, mimeType: record.mimeType, kind: record.kind,
    }));
    const serialized = JSON.stringify(records);
    if (serialized.length > 45000) fail('INVALID_REQUEST', 'This plot has too much document metadata for its legacy cell; archive unused associations first.');
    snapshot.plots.find(row => row[0] === plotNo)[15] = serialized;
  }
  function applyMutation(input, operation, payload, options = {}) {
    const p = validatePayload(operation, payload);
    validateSnapshot(input);
    const restoringPlot = operation === 'plot.archive' && p.archived === false;
    if (operation !== 'opening.adjust' && !restoringPlot) requireReconciled(input);
    const snapshot = clone(input);
    const now = options.now;
    if (typeof now !== 'string' || !Number.isFinite(Date.parse(now))) fail('INVALID_STATE', 'A server timestamp is required.');
    const actor = clone(options.actor || { type: 'vercel-deployment', deployment: 'unknown' });
    let row = p.plotNo ? snapshot.plots.find(item => item[0] === p.plotNo) : null;
    let detail = p.plotNo ? snapshot.plotDetails.find(item => item.plotNo === p.plotNo) : null;
    if (p.plotNo && !row && operation !== 'plot.create') fail('NOT_FOUND', 'Plot not found.');
    if (detail && detail.archived && operation !== 'plot.archive' && operation !== 'plot.create') fail('ARCHIVED_PLOT', 'Restore this archived plot before changing its records.');
    if (operation === 'plot.create' || operation === 'plot.update') {
      if (operation === 'plot.create') {
        if (row) fail('ALREADY_EXISTS', 'That plot number already exists.');
        row = [p.plotNo, '', '', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '', '', '', '', ''];
        detail = defaultDetails(p.plotNo, now);
        snapshot.plots.push(row); snapshot.plotDetails.push(detail);
      }
      if (own(p, 'areaSqM')) row[3] = p.areaSqM;
      if (own(p, 'areaSqFt')) row[4] = p.areaSqFt;
      ['layoutNo', 'surveyNo', 'status', 'plotType', 'reservation'].forEach(key => { if (own(p, key)) detail[key] = p[key]; });
      if (p.dimensions) Object.assign(detail.dimensions, p.dimensions);
      if (p.surroundings) Object.assign(detail.surroundings, p.surroundings);
      if (p.client) {
        if (own(p.client, 'name')) row[1] = p.client.name;
        if (own(p.client, 'city')) row[2] = p.client.city;
        if (own(p.client, 'notes')) row[19] = p.client.notes;
        ['phone', 'email', 'address', 'date'].forEach(key => { if (own(p.client, key)) detail.client[key] = p.client[key]; });
      }
      if (p.financials) {
        [['ratePerSqFt', 5], ['finalValue', 6], ['expectedCheque', 7], ['expectedCash', 8]].forEach(pair => { if (own(p.financials, pair[0])) row[pair[1]] = p.financials[pair[0]]; });
        if (safeSum([paise(row[7]), paise(row[8])]) !== paise(row[6])) fail('INVALID_REQUEST', 'Expected cheque plus expected cash must equal the negotiated value.');
      }
      detail.updatedAt = now; detail.updatedBy = actor;
      if (p.financials || operation === 'plot.create') updatePrimaryRow(snapshot, p.plotNo);
    } else if (operation === 'plot.archive') {
      detail.archived = p.archived; detail.updatedAt = now; detail.updatedBy = actor;
    } else if (operation === 'payment.save') {
      const existing = snapshot.transactions.find(item => item.id === p.id);
      if (existing && (existing.plotNo !== p.plotNo || existing.ledger !== p.ledger)) fail('INVALID_REQUEST', 'A payment ID cannot move between plots or ledgers.');
      if (existing && existing.status === 'void') fail('INVALID_REQUEST', 'A void payment cannot be reactivated. Create a new correction entry.');
      if (existing) reason(p.reason);
      const saved = { ...p, status: 'active', createdAt: existing ? existing.createdAt : now, updatedAt: now, updatedBy: actor };
      delete saved.reason;
      if (existing) Object.assign(existing, saved); else snapshot.transactions.push(saved);
      if (p.ledger === 'primary') updatePrimaryRow(snapshot, p.plotNo);
    } else if (operation === 'payment.void') {
      const existing = snapshot.transactions.find(item => item.id === p.id && item.plotNo === p.plotNo);
      if (!existing) fail('NOT_FOUND', 'Payment not found.');
      if (existing.status === 'void') fail('INVALID_REQUEST', 'Payment is already void.');
      existing.status = 'void'; existing.updatedAt = now; existing.updatedBy = actor;
      if (existing.ledger === 'primary') updatePrimaryRow(snapshot, p.plotNo);
    } else if (operation === 'opening.adjust') {
      detail.openingReceivedCheque = p.openingReceivedCheque; detail.openingReceivedCash = p.openingReceivedCash;
      detail.updatedAt = now; detail.updatedBy = actor;
      updatePrimaryRow(snapshot, p.plotNo);
    } else if (operation === 'ledger.configure') {
      ['payoutSubLedger', 'resaleData', 'avinyaCrossAccount'].forEach(key => { if (own(p, key)) detail[key] = p[key]; });
      detail.updatedAt = now; detail.updatedBy = actor;
    } else if (operation === 'enquiry.save') {
      const existing = snapshot.enquiries.find(item => item.id === p.id);
      if (existing && existing.archived) fail('ARCHIVED_ENQUIRY', 'Restore this archived enquiry before changing its details.');
      const saved = { ...p, archived: existing ? existing.archived : false, createdAt: existing ? existing.createdAt : now, updatedAt: now, updatedBy: actor };
      if (existing) Object.assign(existing, saved); else snapshot.enquiries.push(saved);
    } else if (operation === 'enquiry.archive') {
      const existing = snapshot.enquiries.find(item => item.id === p.id);
      if (!existing) fail('NOT_FOUND', 'Enquiry not found.');
      existing.archived = p.archived; existing.updatedAt = now; existing.updatedBy = actor;
    } else if (operation === 'expenditure.save') {
      const existing = snapshot.expenditures.find(item => item.id === p.id);
      if (existing && existing.status === 'void') fail('INVALID_REQUEST', 'A void cash-flow record cannot be reactivated.');
      if (existing) reason(p.reason);
      const saved = { ...p, status: 'active', createdAt: existing ? existing.createdAt : now, updatedAt: now, updatedBy: actor };
      delete saved.reason;
      if (existing) Object.assign(existing, saved); else snapshot.expenditures.push(saved);
    } else if (operation === 'expenditure.void') {
      const existing = snapshot.expenditures.find(item => item.id === p.id);
      if (!existing) fail('NOT_FOUND', 'Cash-flow record not found.');
      if (existing.status === 'void') fail('INVALID_REQUEST', 'Cash-flow record is already void.');
      existing.status = 'void'; existing.updatedAt = now; existing.updatedBy = actor;
    } else if (operation === 'document.link' || operation === 'document.upload') {
      const existing = snapshot.documents.find(item => item.id === p.id);
      if (existing && existing.plotNo !== p.plotNo) fail('INVALID_REQUEST', 'A document ID cannot move between plots.');
      if (existing && existing.archived) fail('INVALID_REQUEST', 'An archived document association cannot be reactivated. Use a new ID.');
      if (operation === 'document.upload' && existing) fail('ALREADY_EXISTS', 'This document ID already exists.');
      let file = { fileId: '', mimeType: '', url: p.url };
      if (operation === 'document.upload') {
        if (!options.file || typeof options.file.fileId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(options.file.fileId)) fail('UPLOAD_REQUIRED', 'The validated upload requires its private Drive file.');
        file = { fileId: options.file.fileId, mimeType: p.mimeType, url: https(options.file.url) };
      }
      if (p.kind === 'map') snapshot.documents.filter(item => item.plotNo === p.plotNo && item.kind === 'map' && item.id !== p.id && !item.archived).forEach(item => {
        item.archived = true; item.updatedAt = now; item.updatedBy = actor;
      });
      const saved = { id: p.id, plotNo: p.plotNo, name: p.name, kind: p.kind, ...file, archived: false, createdAt: existing ? existing.createdAt : now, updatedAt: now, updatedBy: actor };
      if (existing) Object.assign(existing, saved); else snapshot.documents.push(saved);
      syncDocumentCell(snapshot, p.plotNo);
    } else if (operation === 'document.unlink') {
      const existing = snapshot.documents.find(item => item.id === p.id && item.plotNo === p.plotNo);
      if (!existing) fail('NOT_FOUND', 'Document association not found.');
      if (existing.archived) fail('INVALID_REQUEST', 'Document association is already archived.');
      existing.archived = true; existing.updatedAt = now; existing.updatedBy = actor;
      syncDocumentCell(snapshot, p.plotNo);
    }
    validateSnapshot(snapshot);
    if (!restoringPlot) requireReconciled(snapshot, operation === 'opening.adjust' ? p.plotNo : undefined);
    return snapshot;
  }
  function canonicalState(snapshot, options) {
    validateSnapshot(snapshot);
    const warnings = [];
    const inconsistent = discrepancies(snapshot);
    if (inconsistent.length) warnings.push('Receipt reconciliation is required for plot(s) ' + inconsistent.join(', ') + '; historical opening balances and itemized payments have not been invented or overwritten.');
    const plots = snapshot.plots.map(row => {
      const detail = snapshot.plotDetails.find(item => item.plotNo === row[0]);
      const transactions = snapshot.transactions.filter(item => item.plotNo === row[0]);
      const docs = snapshot.documents.filter(item => item.plotNo === row[0] && !item.archived).map(item => clone(item));
      const map = docs.filter(item => item.kind === 'map').sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).pop();
      const payouts = transactions.filter(item => item.ledger === 'payoutPrimary' || item.ledger === 'payoutSecondary');
      const resaleEntries = transactions.filter(item => item.ledger === 'resale');
      const payout = detail.payoutSubLedger || payouts.length ? {
        title: detail.payoutSubLedger ? detail.payoutSubLedger.title : 'Paid against plot',
        primaryEntries: payouts.filter(item => item.ledger === 'payoutPrimary').map(item => clone(item)),
        secondaryEntries: payouts.filter(item => item.ledger === 'payoutSecondary').map(item => clone(item)),
        totalAmount: safeSum(payouts.filter(item => item.ledger === 'payoutPrimary' && item.status === 'active').map(item => paise(item.amount))) / 100,
      } : null;
      const resale = detail.resaleData || resaleEntries.length ? {
        buyer: '', total: 0, rate: 0, summaryNote: '', jointAccountCheque: 0, dmbCash: 0,
        ...(detail.resaleData || {}), transactions: resaleEntries.map(item => clone(item)),
      } : null;
      if (row[16] || row[17]) warnings.push('Plot ' + row[0] + ': original Q/R ledger text is retained separately; it is not automatically treated as a payment.');
      return {
        id: 'P' + row[0], plotNo: row[0], areaSqM: row[3], areaSqFt: row[4],
        layoutNo: detail.layoutNo, surveyNo: detail.surveyNo, status: detail.status, plotType: detail.plotType, reservation: detail.reservation,
        archived: detail.archived, dimensions: clone(detail.dimensions), surroundings: clone(detail.surroundings),
        plotMapUrl: map ? (map.fileId ? '/api/file?documentId=' + encodeURIComponent(map.id) : map.url) : null,
        client: { name: row[1], city: row[2], ...clone(detail.client), notes: row[19], documents: docs },
        financials: {
          ratePerSqFt: row[5], basePrice: row[5], finalValue: row[6], expectedCheque: row[7], expectedCash: row[8],
          aggregateReceivedCheque: row[9], aggregateReceivedCash: row[10],
          openingReceivedCheque: detail.openingReceivedCheque, openingReceivedCash: detail.openingReceivedCash,
          paymentHistory: transactions.filter(item => item.ledger === 'primary').map(item => clone(item)),
          historyStatus: 'opening-plus-itemized',
          recordedTotalReceived: row[11], recordedChequeBalance: row[12], recordedCashBalance: row[13], recordedTotalBalance: row[14],
        },
        payoutSubLedger: payout, resaleData: resale, avinyaCrossAccount: clone(detail.avinyaCrossAccount),
        legacyColumns: { payoutSubLedger: row[16], resaleSchedule: row[17] },
      };
    });
    return {
      ok: true, schemaVersion: 2, revision: options.revision, loadedAt: options.loadedAt,
      source: { spreadsheetId: options.spreadsheetId, sheetName: 'Plot Master', environment: options.environment, readOnly: !options.write },
      capabilities: { write: !!options.write, upload: !!options.write && !!options.upload },
      plots, enquiries: clone(snapshot.enquiries), expenditures: clone(snapshot.expenditures), warnings,
    };
  }
  function auditChanges(before, after) {
    const changes = [];
    ['plots'].concat(TABLE_KEYS).forEach(table => {
      const key = record => table === 'plots' ? String(record[0]) : record.id;
      const previous = new Map(before[table].map(record => [key(record), record]));
      after[table].forEach(record => {
        const old = previous.get(key(record)) || null;
        if (JSON.stringify(old) !== JSON.stringify(record)) changes.push({ table, id: key(record), before: old, after: record });
      });
    });
    return changes;
  }
  return { validatePayload, validateFile, validateSnapshot, initialize, applyMutation, canonicalState, primaryTotals, discrepancies, auditChanges, paise, safeSum, fail, TABLE_KEYS };
})();
