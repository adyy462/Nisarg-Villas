import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { NisargEngine as Engine } from '../backend/engine.js';

const now = '2026-11-29T10:00:00.000Z';
const actor = { type: 'vercel-deployment', deployment: 'anonymous-test.vercel.app' };
const row = (plotNo = 1) => [plotNo, 'Example owner', 'Example city', 100, 1076.39, 10, 1000, 600, 400, 250.25, 100.15, 350.4, 349.75, 299.85, 649.6, '', '', '', '', ''];
const initial = () => ({ plots: [row()], plotDetails: [], transactions: [], enquiries: [], expenditures: [], documents: [] });
const initialized = () => Engine.initialize(initial(), now);
const options = { now, actor };
const payment = (overrides = {}) => ({ id: 'payment-1', plotNo: 1, ledger: 'primary', date: '2026-11-29', mode: 'Cash', amount: 0.2, reference: 'Example; pipe | double::colon', note: '', ...overrides });
const change = (snapshot, operation, payload, extra = {}) => Engine.applyMutation(snapshot, operation, payload, { ...options, ...extra });
const source = await readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const generated = await readFile(new URL('../apps-script/Engine.gs', import.meta.url), 'utf8');

function harness() {
  const data = {
    sheets: [{ id: 10, title: 'Plot Master', maxRows: 1000, columns: 20, values: [] }, { id: 11, title: 'Unrelated notes', maxRows: 1000, columns: 2, values: [['Keep', 'untouched']] }],
    properties: { SPREADSHEET_ID: 'synthetic_spreadsheet_1234567890', API_SECRET: '0123456789abcdef'.repeat(4), UPLOAD_FOLDER_ID: 'private_folder_1234567890', REFERENCE_FOLDER_ID: 'private_folder_1234567890', DEEDS_FOLDER_ID: 'deeds_folder_1234567890', APP_ENVIRONMENT: 'test', WRITES_ENABLED: 'true' },
    openCount: 0, spreadsheetAppReads: 0, apiMetadataReads: 0, apiValueReads: 0,
    batchCalls: 0, failNextBatch: false, failReadAfterNextBatch: false, failNextApiRead: false,
    staleSpreadsheetApp: false, staleApiAfterNextBatch: false, apiReadSnapshot: null,
    lockBusy: false, locked: false,
    files: [], fileCreates: 0, driveReads: 0, driveOperations: 0, requests: [], cache: new Map(), accessToken: '',
    activeEmail: '', effectiveEmail: '', htmlRenders: 0,
  };
  const copy = value => JSON.parse(JSON.stringify(value));
  let spreadsheetAppSnapshot = null;
  const builtInSheets = () => data.staleSpreadsheetApp ? (spreadsheetAppSnapshot ||= copy(data.sheets)) : data.sheets;
  function sheetHandle(sheetId) {
    const current = () => builtInSheets().find(sheet => sheet.id === sheetId);
    return {
      getSheetId: () => sheetId,
      getMaxRows: () => current().maxRows,
      getLastRow: () => {
        let last = current().values.length;
        while (last && current().values[last - 1].every(cell => cell === '')) last -= 1;
        return last;
      },
      getRange: (startRow, startCol, height, width) => ({ getValues: () => Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => current().values[startRow - 1 + r]?.[startCol - 1 + c] ?? '')) }),
    };
  }
  const workbook = { getSheetByName: title => { const sheet = builtInSheets().find(item => item.title === title); return sheet ? sheetHandle(sheet.id) : null; }, getSheets: () => builtInSheets().map(sheet => sheetHandle(sheet.id)) };
  const blob = (bytes, mime = 'application/octet-stream', name = '') => {
    const buffer = Buffer.from(bytes);
    return { getDataAsString: () => buffer.toString('utf8'), getBytes: () => [...buffer].map(byte => byte > 127 ? byte - 256 : byte), getContentType: () => mime, buffer, name };
  };
  const context = vm.createContext({
    console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...data.properties }),
      setProperties: values => Object.assign(data.properties, values),
      deleteProperty: key => { delete data.properties[key]; },
    }) },
    CacheService: { getScriptCache: () => ({
      get: key => data.cache.get(key) || null,
      put: (key, value) => { data.cache.set(key, String(value)); },
      remove: key => data.cache.delete(key),
    }) },
    Session: { getActiveUser: () => ({ getEmail: () => data.activeEmail }), getEffectiveUser: () => ({ getEmail: () => data.effectiveEmail }) },
    HtmlService: { createHtmlOutputFromFile: name => {
      data.htmlRenders++;
      return { fileName: name, title: '', metaTags: {}, setTitle(value) { this.title = value; return this; }, addMetaTag(key, value) { this.metaTags[key] = value; return this; } };
    } },
    SpreadsheetApp: { openById: id => { data.openCount++; data.spreadsheetAppReads++; assert.equal(id, data.properties.SPREADSHEET_ID); return workbook; } },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (data.lockBusy || data.locked) return false; data.locked = true; return true; }, releaseLock: () => { data.locked = false; } }) },
    Utilities: {
      Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value, 'utf8').digest()],
      computeHmacSha256Signature: (value, key) => [...createHmac('sha256', key).update(value, 'utf8').digest()],
      base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
      base64DecodeWebSafe: value => [...Buffer.from(value, 'base64url')],
      base64Encode: bytes => Buffer.from(bytes).toString('base64'),
      newBlob: blob, getUuid: randomUUID,
    },
    Sheets: { Spreadsheets: {
      get: (spreadsheetId, options) => {
        assert.equal(spreadsheetId, data.properties.SPREADSHEET_ID);
        data.openCount++; data.apiMetadataReads++;
        if (data.failNextApiRead) { data.failNextApiRead = false; throw new Error('Injected API read failure'); }
        assert.equal(typeof options.fields, 'string');
        const source = data.apiReadSnapshot || data.sheets;
        return { spreadsheetId, sheets: source.map(sheet => ({ properties: { sheetId: sheet.id, title: sheet.title, gridProperties: { rowCount: sheet.maxRows, columnCount: sheet.columns } } })) };
      },
      Values: { batchGet: (spreadsheetId, options) => {
        assert.equal(spreadsheetId, data.properties.SPREADSHEET_ID);
        data.apiValueReads++;
        assert.equal(options.majorDimension, 'ROWS');
        assert.equal(options.valueRenderOption, 'UNFORMATTED_VALUE');
        assert.equal(options.dateTimeRenderOption, 'SERIAL_NUMBER');
        const source = data.apiReadSnapshot || data.sheets;
        const valueRanges = Array.from(options.ranges, range => {
          const match = /^'((?:[^']|'')+)'!A1:([A-Z]+)([1-9]\d*)$/.exec(range);
          assert.ok(match, 'Expected an explicit quoted business-table range');
          const title = match[1].replaceAll("''", "'");
          const width = [...match[2]].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
          const sheet = source.find(sheet => sheet.title === title);
          if (!sheet) throw new Error('Unknown API sheet');
          const lastRow = Number(match[3]);
          assert.ok(lastRow <= sheet.maxRows && lastRow <= 100000, 'The data read must be explicitly bounded by the validated grid');
          const values = sheet.values.slice(0, lastRow).map(row => {
            const cells = row.slice(0, width);
            while (cells.length && cells.at(-1) === '') cells.pop();
            return cells;
          });
          while (values.length && values.at(-1).length === 0) values.pop();
          return { range, majorDimension: 'ROWS', ...(values.length ? { values } : {}) };
        });
        data.apiReadSnapshot = null;
        return { spreadsheetId, valueRanges };
      } },
      batchUpdate: ({ requests }, spreadsheetId) => {
      assert.equal(spreadsheetId, data.properties.SPREADSHEET_ID);
      data.batchCalls++;
      data.requests = copy(requests);
      const next = copy(data.sheets);
      for (const request of requests) {
        if (request.addSheet) {
          const p = request.addSheet.properties;
          if (next.some(sheet => sheet.id === p.sheetId || sheet.title === p.title)) throw new Error('Duplicate sheet');
          next.push({ id: p.sheetId, title: p.title, maxRows: p.gridProperties.rowCount, columns: p.gridProperties.columnCount, values: [] });
        } else if (request.appendDimension) {
          const p = request.appendDimension;
          const sheet = next.find(item => item.id === p.sheetId);
          if (!sheet || p.dimension !== 'ROWS') throw new Error('Invalid append');
          sheet.maxRows += p.length;
        } else if (request.updateCells) {
          const p = request.updateCells;
          const sheet = next.find(item => item.id === p.start.sheetId);
          if (!sheet || p.fields !== 'userEnteredValue') throw new Error('Invalid update');
          for (let r = 0; r < p.rows.length; r++) {
            const target = p.start.rowIndex + r;
            if (target >= sheet.maxRows) throw new Error('Grid row exceeded');
            while (sheet.values.length <= target) sheet.values.push(Array(sheet.columns).fill(''));
            p.rows[r].values.forEach((cell, index) => {
              if (p.start.columnIndex + index >= sheet.columns) throw new Error('Grid column exceeded');
              const value = cell.userEnteredValue;
              assert.ok(!Object.hasOwn(value, 'formulaValue'), 'All strings must remain literal values');
              sheet.values[target][p.start.columnIndex + index] = Object.hasOwn(value, 'stringValue') ? value.stringValue : value.numberValue;
            });
          }
        } else throw new Error('Unsupported fake request');
      }
      if (data.failNextBatch) { data.failNextBatch = false; throw new Error('Injected atomic rejection'); }
      if (data.staleApiAfterNextBatch) { data.staleApiAfterNextBatch = false; data.apiReadSnapshot = copy(data.sheets); }
      data.sheets = next;
      if (data.failReadAfterNextBatch) { data.failReadAfterNextBatch = false; data.failNextApiRead = true; }
      return { replies: requests.map(() => ({})) };
    } } },
    DriveApp: {
      Access: { ANYONE: 'anyone', ANYONE_WITH_LINK: 'link', PRIVATE: 'private' },
      getFolderById: id => {
        data.driveOperations++;
        assert.ok([data.properties.REFERENCE_FOLDER_ID, data.properties.DEEDS_FOLDER_ID].includes(id), 'Outside designated folders');
        return {
          getSharingAccess: () => 'private',
          getParents: () => {
            const entries = id === data.properties.DEEDS_FOLDER_ID ? [{ getId: () => data.properties.REFERENCE_FOLDER_ID }] : [];
            let index = 0; return { hasNext: () => index < entries.length, next: () => entries[index++] };
          },
        };
      },
      getFileById: id => {
        data.driveOperations++;
        data.driveReads++;
        const file = data.files.find(item => item.id === id);
        if (!file) throw new Error('No file');
        return {
          isTrashed: () => false,
          getSize: () => file.bytes.length,
          getBlob: () => blob(file.bytes, file.mimeType, file.name),
          getSharingAccess: () => file.sharing || 'private',
          getParents: () => {
            const entries = (file.parents || []).map(id => ({ getId: () => id }));
            let index = 0; return { hasNext: () => index < entries.length, next: () => entries[index++] };
          },
        };
      },
    },
    Drive: { Files: {
      list: () => { data.driveOperations++; return { files: data.files.map(file => ({ ...file, size: String(file.bytes.length) })) }; },
      create: (metadata, fileBlob) => {
        data.driveOperations++;
        data.fileCreates++;
        const saved = { ...metadata, id: 'managed_file_' + data.fileCreates + '_1234567890', bytes: [...fileBlob.buffer] };
        data.files.push(saved);
        assert.equal(metadata.description.startsWith('nisarg-v2:'), true);
        assert.equal(metadata.parents[0], data.properties.UPLOAD_FOLDER_ID);
        assert.equal(metadata.permissions, undefined);
        return { id: saved.id, name: saved.name, mimeType: saved.mimeType, size: String(saved.bytes.length) };
      },
    } },
  });
  vm.runInContext(generated + '\n' + source, context);
  data.sheets[0].values = [Array.from(context.NISARG_MASTER_HEADERS), row()];
  function signed(payload, { requestId = randomUUID(), issuedAt = Date.now(), decodedHexKey = false, signerActor = actor, target = { spreadsheetId: data.properties.SPREADSHEET_ID, environment: data.properties.APP_ENVIRONMENT }, omitTarget = false } = {}) {
    const body = { ...payload, actor: signerActor };
    if (omitTarget) delete body.target; else body.target = target;
    const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const key = decodedHexKey ? Buffer.from(data.properties.API_SECRET, 'hex') : data.properties.API_SECRET;
    const signature = createHmac('sha256', key).update('2.' + requestId + '.' + issuedAt + '.' + encoded).digest('base64url');
    return { postData: { contents: JSON.stringify({ protocol: 2, requestId, issuedAt, payload: encoded, signature }) } };
  }
  function call(payload, options) { return JSON.parse(context.doPost(signed(payload, options)).text); }
  function read() { return call({ action: 'readState' }); }
  function mutate(operation, payload, requestOptions = {}) {
    const revision = requestOptions.revision || read().revision;
    return call({ action: 'mutate', revision, operation, payload }, requestOptions);
  }
  function enableInternal() {
    data.properties.INTERNAL_APP_ENABLED = 'true';
    data.properties.INTERNAL_OWNER_EMAIL = 'owner@example.test';
    data.activeEmail = 'owner@example.test'; data.effectiveEmail = 'owner@example.test';
    data.properties.APP_PASSWORD_SALT = 'test_salt_0123456789abcdef0123456789abcdef';
    data.properties.APP_PASSWORD_HASH = createHash('sha256').update(data.properties.APP_PASSWORD_SALT + ':' + 'synthetic-test-password', 'utf8').digest('hex');
    const response = context.nisargInternalUnlock('synthetic-test-password');
    assert.equal(response.ok, true);
    data.accessToken = response.accessToken;
  }
  const target = () => ({ spreadsheetId: data.properties.SPREADSHEET_ID, environment: data.properties.APP_ENVIRONMENT });
  const rpc = input => copy(context.nisargInternalRequest({ ...input, accessToken: data.accessToken }));
  return { data, context, signed, call, read, mutate, rpc, enableInternal, target, snapshot: () => copy(data.sheets) };
}

test('initialization captures undated opening balances exactly once', () => {
  const input = initial();
  const snapshot = Engine.initialize(input, now);
  assert.equal(snapshot.plotDetails[0].openingReceivedCheque, 250.25);
  assert.equal(snapshot.plotDetails[0].openingReceivedCash, 100.15);
  assert.deepEqual(snapshot.transactions, []);
  assert.deepEqual(input, initial());
  assert.deepEqual(Engine.initialize(snapshot, '2027-01-01T00:00:00Z'), snapshot);
});

test('signed payments, corrections, voids and opening corrections preserve paise', () => {
  let snapshot = change(initialized(), 'payment.save', payment());
  assert.equal(snapshot.plots[0][10], 100.35);
  assert.equal(snapshot.plots[0][11], 350.6);
  assert.throws(() => change(snapshot, 'payment.save', payment({ amount: -0.1 })), /Reason/);
  snapshot = change(snapshot, 'payment.save', payment({ amount: -0.1, reason: 'Correct entry' }));
  assert.equal(snapshot.plots[0][10], 100.05);
  snapshot = change(snapshot, 'payment.void', { id: 'payment-1', plotNo: 1, reason: 'Voided' });
  assert.equal(snapshot.plots[0][10], 100.15);
  assert.equal(snapshot.transactions[0].status, 'void');
  assert.throws(() => change(snapshot, 'payment.save', payment({ reason: 'Reactivate' })), /cannot be reactivated/);
  snapshot = change(snapshot, 'opening.adjust', { plotNo: 1, openingReceivedCheque: -0.2, openingReceivedCash: 0, reason: 'Historical correction' });
  assert.equal(snapshot.plots[0][11], -0.2);
  assert.equal(snapshot.plots[0][14], 1000.2);
});

test('secondary ledgers never enter primary receipts and retain configuration', () => {
  let snapshot = initialized();
  for (const ledger of ['resale', 'payoutPrimary', 'payoutSecondary']) snapshot = change(snapshot, 'payment.save', payment({ id: ledger, ledger, amount: 50 }));
  snapshot = change(snapshot, 'ledger.configure', {
    plotNo: 1, payoutSubLedger: { title: 'Example payout' },
    resaleData: { buyer: 'Example buyer', total: 100, rate: 1, summaryNote: 'Example', jointAccountCheque: 25, dmbCash: 75 },
    avinyaCrossAccount: { note: 'Example', rows: [{ id: 'cross-1', project: 'Example project', chqBal: 10, cashBal: 20, totalBal: 30, isTotal: false }] },
  });
  assert.equal(snapshot.plots[0][11], 350.4);
  const state = Engine.canonicalState(snapshot, { revision: 'example', loadedAt: now, spreadsheetId: 'synthetic', environment: 'test', write: true, upload: false });
  assert.equal(state.plots[0].resaleData.transactions.length, 1);
  assert.equal(state.plots[0].payoutSubLedger.primaryEntries.length, 1);
  assert.equal(state.plots[0].financials.paymentHistory.length, 0);
});

test('plot create/update/archive preserves receipts and legacy cells', () => {
  const input = initialized();
  input.plots[0][16] = 'Old payout text';
  input.plots[0][17] = 'Old resale text';
  let snapshot = change(input, 'plot.update', { plotNo: 1, client: { name: '=literal name', notes: '' }, financials: { finalValue: 1200, expectedCheque: 700, expectedCash: 500 } });
  assert.equal(snapshot.plots[0][9], 250.25);
  assert.equal(snapshot.plots[0][16], 'Old payout text');
  assert.equal(snapshot.plots[0][17], 'Old resale text');
  assert.equal(snapshot.plotDetails[0].status, 'Not recorded');
  snapshot = change(snapshot, 'plot.create', { plotNo: 37, client: { name: '' }, status: 'Available' });
  assert.equal(snapshot.plots.length, 2);
  assert.equal(snapshot.plots[1][11], 0);
  snapshot = change(snapshot, 'plot.archive', { plotNo: 1, archived: true, reason: 'Archive layout record' });
  assert.equal(snapshot.plots.length, 2);
  assert.equal(snapshot.plotDetails[0].archived, true);
  assert.throws(() => change(snapshot, 'plot.update', { plotNo: 1, client: { city: 'Different city' } }), /Restore this archived plot/);
  snapshot = change(snapshot, 'plot.archive', { plotNo: 1, archived: false, reason: 'Restore for correction' });
  assert.throws(() => change(snapshot, 'plot.update', { plotNo: 1, financials: { finalValue: 1 } }), /must equal/);
  assert.throws(() => change(snapshot, 'plot.update', { plotNo: 1, financials: { aggregateReceivedCash: 0 } }), /unsupported field/);
});

test('CRM and cash-flow CRUD remain separate from plot receipts', () => {
  const enquiry = { id: 'enquiry-1', date: '2026-11-29', name: 'Example', phone: '', interestedPlot: '37', requirements: '', status: 'New', followUpDate: '', notes: '=literal note' };
  let snapshot = change(initialized(), 'enquiry.save', enquiry);
  snapshot = change(snapshot, 'enquiry.archive', { id: 'enquiry-1', archived: true, reason: 'Closed' });
  assert.throws(() => change(snapshot, 'enquiry.save', { ...enquiry, notes: 'Changed' }), error => error.code === 'ARCHIVED_ENQUIRY');
  snapshot = change(snapshot, 'enquiry.archive', { id: 'enquiry-1', archived: false, reason: 'Reopened' });
  snapshot = change(snapshot, 'enquiry.save', { ...enquiry, notes: 'Changed after restoration' });
  assert.equal(snapshot.enquiries[0].notes, 'Changed after restoration');
  snapshot = change(snapshot, 'enquiry.archive', { id: 'enquiry-1', archived: true, reason: 'Closed again' });
  snapshot = change(snapshot, 'expenditure.save', { id: 'expense-1', date: '2026-11-29', particulars: 'Example', group: 'Other', division: '', received: 0, expended: 0.25 });
  assert.throws(() => change(snapshot, 'expenditure.save', { id: 'expense-1', date: '2026-11-29', particulars: 'Correction', group: 'Other', division: '', received: 0, expended: 0.5 }), /Reason/);
  snapshot = change(snapshot, 'expenditure.void', { id: 'expense-1', reason: 'Duplicate' });
  assert.equal(snapshot.enquiries[0].archived, true);
  assert.equal(snapshot.expenditures[0].status, 'void');
  assert.equal(snapshot.plots[0][11], 350.4);
});

test('metadata edits leave unrelated legacy financial cells unchanged', () => {
  const input = initialized();
  input.plots[0][11] = 999;
  input.plots[0][12] = 888;
  input.plots[0][13] = 777;
  input.plots[0][14] = 666;
  const output = change(input, 'plot.update', { plotNo: 1, client: { notes: 'Metadata change only' } });
  assert.deepEqual(output.plots[0].slice(5, 19), input.plots[0].slice(5, 19));
});

test('several manually changed receipt totals can be reconciled one plot at a time', () => {
  let snapshot = change(initialized(), 'plot.create', { plotNo: 37 });
  snapshot = change(snapshot, 'plot.archive', { plotNo: 37, archived: true, reason: 'Archive' });
  snapshot.plots[0][9] = 260.25;
  snapshot.plots[1][10] = -5.15;
  assert.deepEqual(Engine.discrepancies(snapshot), [1, 37]);
  snapshot = change(snapshot, 'opening.adjust', { plotNo: 1, openingReceivedCheque: 260.25, openingReceivedCash: 100.15, reason: 'Reconcile reviewed receipt' });
  assert.deepEqual(Engine.discrepancies(snapshot), [37]);
  assert.equal(snapshot.plots[1][10], -5.15);
  assert.throws(() => change(snapshot, 'payment.save', payment()), error => error.code === 'RECONCILIATION_REQUIRED');
  snapshot = change(snapshot, 'plot.archive', { plotNo: 37, archived: false, reason: 'Restore for reconciliation' });
  assert.deepEqual(Engine.discrepancies(snapshot), [37]);
  snapshot = change(snapshot, 'opening.adjust', { plotNo: 37, openingReceivedCheque: 0, openingReceivedCash: -5.15, reason: 'Reconcile reviewed reversal' });
  assert.deepEqual(Engine.discrepancies(snapshot), []);
  snapshot = change(snapshot, 'payment.save', payment());
  assert.equal(Engine.discrepancies(snapshot).length, 0);
});

test('strict validation rejects malformed dates, values, fields and file types', () => {
  const snapshot = initialized();
  for (const amount of [0, NaN, Infinity, 0.001, '1.00']) assert.throws(() => change(snapshot, 'payment.save', payment({ amount })));
  assert.throws(() => change(snapshot, 'payment.save', payment({ date: '2026-02-30' })), /calendar/);
  assert.throws(() => change(snapshot, 'payment.save', payment({ rogue: 'field' })), /unsupported field/);
  assert.throws(() => Engine.validateFile({ name: 'fake.pdf', mimeType: 'application/pdf', base64: Buffer.from('not a PDF').toString('base64'), kind: 'document' }), /does not match/);
  assert.throws(() => Engine.validateFile({ name: '../bad.pdf', mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.4').toString('base64'), kind: 'document' }), /directory/);
  assert.throws(() => change(snapshot, 'document.link', { id: 'doc-1', plotNo: 1, name: 'Example', url: 'javascript:alert(1)', kind: 'document' }), /HTTPS/);
});

test('GAS authenticates before opening the workbook; HMAC uses the string key', () => {
  const app = harness();
  assert.equal(JSON.parse(app.context.doGet().text).authenticationRequired, true);
  assert.equal(app.data.openCount, 0);
  assert.equal(JSON.parse(app.context.doPost({ postData: { contents: '{}' } }).text).ok, false);
  assert.equal(app.call({ action: 'readState' }, { issuedAt: Date.now() - 400000 }).code, 'AUTH_REQUIRED');
  assert.equal(app.call({ action: 'readState' }, { decodedHexKey: true }).code, 'AUTH_REQUIRED');
  assert.equal(app.data.openCount, 0);
  assert.equal(app.data.apiMetadataReads, 0);
  assert.equal(app.data.apiValueReads, 0);
  assert.equal(app.data.batchCalls, 0);
});

test('every signed action requires the exact workbook and environment before any Sheets or Drive access', () => {
  const app = harness();
  const original = app.snapshot();
  const target = { spreadsheetId: app.data.properties.SPREADSHEET_ID, environment: 'test' };
  const actions = [
    { action: 'readState' },
    { action: 'readFile', documentId: 'example-document' },
    { action: 'mutate', revision: 'a'.repeat(64), operation: 'payment.save', payload: payment() },
    { action: 'mutate', revision: 'a'.repeat(64), operation: 'document.upload', payload: { id: 'example-document', plotNo: 1, name: 'Example.pdf', mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.7\nExample').toString('base64'), kind: 'document' } },
  ];
  const invalidTargets = [
    { omitTarget: true }, { target: null }, { target: [] }, { target: 'test' }, { target: {} },
    { target: { spreadsheetId: target.spreadsheetId } }, { target: { environment: 'test' } },
    { target: { ...target, spreadsheetId: 'different_synthetic_workbook_1234567890' } },
    { target: { ...target, environment: 'production' } },
    { target: { ...target, spreadsheetId: 123 } },
    { target: { ...target, extra: 'not permitted' } },
  ];
  for (const action of actions) {
    for (const options of invalidTargets) {
      const result = app.call(action, options);
      assert.equal(result.ok, false);
      assert.equal(result.code, 'TARGET_MISMATCH', action.action + ' must reject a missing or inexact signed target');
      assert.equal(result.saveStatus, undefined, 'Target rejection has not looked up the request receipt and cannot declare a prior save uncommitted');
    }
  }
  for (const counter of ['openCount', 'spreadsheetAppReads', 'apiMetadataReads', 'apiValueReads', 'batchCalls', 'driveOperations', 'driveReads', 'fileCreates']) {
    assert.equal(app.data[counter], 0, counter + ' must remain zero for every rejected target');
  }
  assert.deepEqual(app.snapshot(), original);
  assert.deepEqual(app.data.files, []);
});

test('a valid signature cannot reach a workbook or environment retargeted under the same key', () => {
  for (const [property, value] of [['SPREADSHEET_ID', 'retargeted_synthetic_workbook_1234567890'], ['APP_ENVIRONMENT', 'production']]) {
    const app = harness();
    const original = app.snapshot();
    const event = app.signed({ action: 'mutate', revision: 'a'.repeat(64), operation: 'payment.save', payload: payment() });
    app.data.properties[property] = value;
    const result = JSON.parse(app.context.doPost(event).text);
    assert.equal(result.code, 'TARGET_MISMATCH');
    for (const counter of ['openCount', 'apiMetadataReads', 'apiValueReads', 'batchCalls', 'driveOperations']) assert.equal(app.data[counter], 0);
    assert.deepEqual(app.snapshot(), original);
  }
});

test('the destination is covered by the signature and cannot be rewritten in transit', () => {
  const app = harness();
  const event = app.signed({ action: 'readState' });
  const envelope = JSON.parse(event.postData.contents);
  const payload = JSON.parse(Buffer.from(envelope.payload, 'base64url').toString('utf8'));
  payload.target.environment = 'production';
  envelope.payload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const result = JSON.parse(app.context.doPost({ postData: { contents: JSON.stringify(envelope) } }).text);
  assert.equal(result.code, 'AUTH_REQUIRED');
  assert.equal(app.data.apiMetadataReads, 0);
  assert.equal(app.data.apiValueReads, 0);
  assert.equal(app.data.batchCalls, 0);
  assert.equal(app.data.driveOperations, 0);
});

test('only the verified owner can render the enabled internal UI; default GET remains health-only', () => {
  const app = harness();
  assert.equal(JSON.parse(app.context.doGet({ parameter: {} }).text).authenticationRequired, true);
  assert.throws(() => app.context.doGet({ parameter: { app: '1' } }), error => error.code === 'INTERNAL_APP_DISABLED');
  assert.equal(app.rpc({ action: 'readState' }).code, 'INTERNAL_APP_DISABLED');
  assert.equal(app.data.htmlRenders, 0);
  app.enableInternal();
  const html = app.context.doGet({ parameter: { app: '1' } });
  assert.equal(html.fileName, 'Index');
  assert.equal(html.title, 'Nisarg Villas');
  assert.equal(html.metaTags.viewport, 'width=device-width, initial-scale=1');
  assert.equal(app.data.htmlRenders, 1);
  assert.equal(JSON.parse(app.context.doGet().text).authenticationRequired, true);
  assert.equal(app.data.apiMetadataReads, 0);
  assert.equal(app.data.apiValueReads, 0);
  assert.equal(app.data.batchCalls, 0);
  assert.equal(app.data.driveOperations, 0);
});

test('blank or different active/effective identities cannot use RPC, render HTML or bypass setup/health guards', () => {
  for (const [active, effective] of [
    ['', 'owner@example.test'], ['owner@example.test', ''], ['', ''],
    ['other@example.test', 'owner@example.test'], ['owner@example.test', 'other@example.test'], ['other@example.test', 'other@example.test'],
  ]) {
    const app = harness(); app.enableInternal();
    app.data.activeEmail = active; app.data.effectiveEmail = effective;
    const before = app.snapshot();
    for (const input of [
      { action: 'readState' },
      { action: 'readFile', documentId: 'example-document', target: app.target() },
      { action: 'mutate', requestId: randomUUID(), revision: 'a'.repeat(64), operation: 'payment.save', payload: payment(), target: app.target() },
    ]) {
      const result = app.rpc(input);
      assert.equal(result.code, 'AUTH_REQUIRED');
      assert.equal(result.saveStatus, undefined);
    }
    assert.throws(() => app.context.doGet({ parameter: { app: '1' } }), error => error.code === 'AUTH_REQUIRED');
    assert.throws(() => app.context.setupBackend(), error => error.code === 'AUTH_REQUIRED');
    assert.throws(() => app.context.backendHealth(), error => error.code === 'AUTH_REQUIRED');
    app.data.properties.INTERNAL_APP_ENABLED = 'false';
    assert.throws(() => app.context.setupBackend(), error => error.code === 'AUTH_REQUIRED', 'A previously served page cannot bypass editor guards after the UI is disabled');
    for (const counter of ['openCount', 'apiMetadataReads', 'apiValueReads', 'batchCalls', 'driveOperations', 'htmlRenders']) assert.equal(app.data[counter], 0);
    assert.deepEqual(app.snapshot(), before);
  }
  const unconfigured = harness(); unconfigured.enableInternal();
  delete unconfigured.data.properties.INTERNAL_OWNER_EMAIL;
  assert.equal(unconfigured.rpc({ action: 'readState' }).code, 'NOT_CONFIGURED');
  assert.throws(() => unconfigured.context.setupBackend(), error => error.code === 'NOT_CONFIGURED');
  assert.equal(unconfigured.data.apiMetadataReads, 0);
});

test('owner RPC rejects spoofed actors, setup actions and missing or mismatched write/file targets before I/O', () => {
  const app = harness(); app.enableInternal();
  const request = { action: 'mutate', requestId: randomUUID(), revision: 'a'.repeat(64), operation: 'payment.save', payload: payment(), target: app.target() };
  for (const input of [
    { ...request, actor: { type: 'google-user', email: 'spoofed@example.test' } },
    { action: 'setupBackend' }, { action: 'readState', owner: 'owner@example.test' },
  ]) assert.equal(app.rpc(input).code, 'INVALID_REQUEST');
  for (const target of [undefined, null, {}, { ...app.target(), environment: 'production' }, { ...app.target(), spreadsheetId: 'wrong_synthetic_workbook_1234567890' }, { ...app.target(), extra: 'unexpected' }]) {
    for (const input of [{ ...request, target }, { action: 'readFile', documentId: 'example-document', target }]) {
      const result = app.rpc(input);
      assert.equal(result.code, 'TARGET_MISMATCH');
      assert.equal(result.saveStatus, undefined);
    }
  }
  assert.equal(app.rpc({ action: 'readState', target: { ...app.target(), environment: 'production' } }).code, 'TARGET_MISMATCH');
  assert.equal(app.rpc({ ...request, requestId: '' }).code, 'INVALID_REQUEST');
  assert.equal(app.rpc({ ...request, payload: { large: 'x'.repeat(3100000) } }).code, 'INVALID_REQUEST');
  for (const counter of ['openCount', 'apiMetadataReads', 'apiValueReads', 'batchCalls', 'driveOperations']) assert.equal(app.data[counter], 0);
});

test('owner RPC bootstraps the configured source and operates without a browser or server HMAC key', () => {
  const app = harness(); app.context.setupBackend(); app.enableInternal();
  delete app.data.properties.API_SECRET;
  const state = app.rpc({ action: 'readState' });
  assert.equal(state.ok, true);
  assert.equal(state.source.spreadsheetId, app.target().spreadsheetId);
  assert.equal(state.source.environment, 'test');
  const result = app.rpc({ action: 'mutate', requestId: randomUUID(), revision: state.revision, operation: 'payment.save', payload: payment(), target: app.target() });
  assert.equal(result.ok, true);
  assert.equal(result.state.plots[0].financials.aggregateReceivedCash, 100.35);
  assert.equal(JSON.parse(app.context.doPost({ postData: { contents: '{}' } }).text).code, 'NOT_CONFIGURED', 'The separate HMAC transport still requires its signing configuration');
});

test('numeric request IDs cannot enter durable receipts through either transport', () => {
  const app = harness(); app.enableInternal();
  const before = app.snapshot();
  const mutation = { action: 'mutate', revision: 'a'.repeat(64), operation: 'payment.save', payload: payment() };
  assert.equal(app.rpc({ ...mutation, requestId: 12345678, target: app.target() }).code, 'INVALID_REQUEST');
  assert.equal(app.call(mutation, { requestId: 12345678 }).code, 'AUTH_REQUIRED');
  assert.equal(app.rpc({ ...mutation, requestId: randomUUID(), revision: 12345678, target: app.target() }).code, 'INVALID_REQUEST');
  assert.equal(app.call({ ...mutation, revision: 12345678 }).code, 'INVALID_REQUEST');
  assert.equal(app.rpc({ action: 'readFile', documentId: 12345678, target: app.target() }).code, 'INVALID_REQUEST');
  assert.equal(app.call({ action: 'readFile', documentId: 12345678 }).code, 'INVALID_REQUEST');
  for (const counter of ['openCount', 'apiMetadataReads', 'apiValueReads', 'batchCalls', 'driveOperations']) assert.equal(app.data[counter], 0);
  assert.deepEqual(app.snapshot(), before);
});

test('RPC and HMAC transports share existing receipts while new RPC writes audit the verified Google owner', () => {
  const app = harness(); app.context.setupBackend(); app.enableInternal();
  const originalRevision = app.read().revision;
  const previousId = randomUUID();
  assert.equal(app.mutate('payment.save', payment(), { revision: originalRevision, requestId: previousId }).ok, true);
  const calls = app.data.batchCalls;
  const replay = app.rpc({ action: 'mutate', requestId: previousId, revision: originalRevision, operation: 'payment.save', payload: payment(), target: app.target() });
  assert.equal(replay.replayed, true);
  assert.equal(app.data.batchCalls, calls);
  const payload = payment({ id: 'owner-payment', amount: 0.3 });
  const request = { action: 'mutate', requestId: randomUUID(), revision: replay.revision, operation: 'payment.save', payload, target: app.target() };
  const saved = app.rpc(request);
  assert.equal(saved.ok, true);
  assert.equal(app.data.batchCalls, calls + 1);
  assert.equal(saved.state.plots[0].financials.aggregateReceivedCash, 100.65);
  const record = app.data.sheets.find(sheet => sheet.title === 'App Transactions').values.slice(1).map(row => JSON.parse(row[1])).find(record => record.id === payload.id);
  assert.deepEqual(record.updatedBy, { type: 'google-user', email: 'owner@example.test', deployment: 'apps-script-internal' });
  const receipt = app.data.sheets.find(sheet => sheet.title === 'App Operations').values.slice(1).map(row => JSON.parse(row[1])).find(record => record.id === request.requestId);
  assert.deepEqual(receipt.actor, record.updatedBy);
  assert.equal(app.mutate(request.operation, payload, { revision: request.revision, requestId: request.requestId }).replayed, true);
  assert.equal(app.rpc({ ...request, payload: { ...payload, amount: 1 } }).code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(app.data.batchCalls, calls + 1);
});

test('RPC saves preserve exact precommit outcomes and uncertain-commit recovery during maintenance', () => {
  const app = harness(); app.context.setupBackend(); app.enableInternal();
  const revision = app.rpc({ action: 'readState' }).revision;
  const invalidRequest = { action: 'mutate', requestId: randomUUID(), revision, operation: 'payment.save', payload: payment({ amount: 0.001 }), target: app.target() };
  const invalid = app.rpc(invalidRequest);
  assert.equal(invalid.code, 'INVALID_REQUEST');
  assert.equal(invalid.saveStatus, 'not_committed');
  assert.equal(invalid.requestId, invalidRequest.requestId);
  assert.equal(invalid.spreadsheetId, app.target().spreadsheetId);
  assert.equal(invalid.environment, 'test');
  const request = { ...invalidRequest, requestId: randomUUID(), payload: payment() };
  const batches = app.data.batchCalls;
  app.data.failReadAfterNextBatch = true;
  const failed = app.rpc(request);
  assert.equal(failed.ok, false);
  assert.equal(failed.saveStatus, 'unknown');
  assert.equal(failed.requestId, request.requestId);
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);
  app.data.properties.WRITES_ENABLED = 'false';
  const replay = app.rpc(request);
  assert.equal(replay.replayed, true);
  assert.equal(replay.state.capabilities.write, false);
  assert.equal(app.data.batchCalls, batches + 1);
  const rejected = app.rpc({ ...request, requestId: randomUUID(), revision: replay.revision, payload: payment({ id: 'disabled-new-payment' }) });
  assert.equal(rejected.code, 'WRITES_DISABLED');
  assert.equal(rejected.saveStatus, 'not_committed');
  assert.equal(app.data.batchCalls, batches + 1);
});

test('owner RPC reuses private uploads and validates active-file bytes before returning them', () => {
  const app = harness(); app.context.setupBackend(); app.enableInternal();
  const revision = app.rpc({ action: 'readState' }).revision;
  const payload = { id: 'owner-document', plotNo: 1, name: 'Example.pdf', mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.4\nExample').toString('base64'), kind: 'document' };
  const request = { action: 'mutate', requestId: randomUUID(), revision, operation: 'document.upload', payload, target: app.target() };
  app.data.failNextBatch = true;
  assert.equal(app.rpc(request).saveStatus, 'unknown');
  assert.equal(app.data.fileCreates, 1);
  const saved = app.rpc(request);
  assert.equal(saved.ok, true);
  assert.equal(app.data.fileCreates, 1);
  const fileRequest = { action: 'readFile', documentId: payload.id, target: app.target() };
  const file = app.rpc(fileRequest);
  assert.equal(file.ok, true);
  assert.equal(file.schemaVersion, 2);
  assert.equal(file.spreadsheetId, app.target().spreadsheetId);
  assert.equal(file.environment, 'test');
  assert.equal(file.documentId, payload.id);
  assert.equal(file.base64, payload.base64);
  assert.equal(file.size, Buffer.from(payload.base64, 'base64').length);
  const reads = app.data.driveOperations;
  assert.equal(app.rpc({ ...fileRequest, documentId: app.data.files[0].id }).code, 'NOT_FOUND');
  assert.equal(app.data.driveOperations, reads, 'A raw Drive file ID is not an attachment ID');
  app.data.files[0].bytes = [...Buffer.from('Invalid replacement content')];
  const corrupt = app.rpc(fileRequest);
  assert.equal(corrupt.code, 'INVALID_REQUEST');
  assert.equal(corrupt.base64, undefined);
  app.data.files[0].bytes = [...Buffer.from(payload.base64, 'base64')];
  app.data.files[0].mimeType = 'text/html';
  assert.equal(app.rpc(fileRequest).code, 'INVALID_REQUEST');
  app.data.files[0].mimeType = payload.mimeType;
  const unlink = app.rpc({ action: 'mutate', requestId: randomUUID(), revision: saved.revision, operation: 'document.unlink', payload: { id: payload.id, plotNo: 1, reason: 'Unlink synthetic attachment' }, target: app.target() });
  assert.equal(unlink.ok, true);
  assert.equal(app.rpc(fileRequest).code, 'NOT_FOUND');
  assert.equal(app.data.files.length, 1);
});

test('the HTML RPC surface exposes only guarded entry points and the manifest requests verified email identity', async () => {
  const publicFunctions = [...source.matchAll(/^function ([A-Za-z0-9_]+)\(/gm)].map(match => match[1]).filter(name => !name.endsWith('_')).sort();
  assert.deepEqual(publicFunctions, ['backendHealth', 'doGet', 'doPost', 'nisargInternalRequest', 'nisargInternalUnlock', 'nisargProvisionAppPassword', 'setupBackend']);
  const manifest = JSON.parse(await readFile(new URL('../apps-script/appsscript.json', import.meta.url), 'utf8'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/userinfo.email'));
});

test('GAS setup is additive and idempotent; signed reads have no writes', () => {
  const app = harness();
  const original = app.snapshot();
  app.context.setupBackend();
  assert.equal(app.data.batchCalls, 1);
  assert.deepEqual(app.snapshot().find(sheet => sheet.title === 'Plot Master'), original[0]);
  assert.deepEqual(app.snapshot().find(sheet => sheet.title === 'Unrelated notes'), original[1]);
  app.context.setupBackend();
  assert.equal(app.data.batchCalls, 1);
  const first = app.read();
  const second = app.read();
  assert.equal(first.ok, true);
  assert.equal(first.revision, second.revision);
  assert.equal(first.plots[0].financials.openingReceivedCash, 100.15);
  assert.equal(first.plots[0].financials.paymentHistory.length, 0);
  assert.equal(first.source.readOnly, false);
  assert.equal(app.data.batchCalls, 1);
});

test('successful API writes remain visible while SpreadsheetApp metadata and values stay stale', () => {
  const app = harness();
  app.data.staleSpreadsheetApp = true;
  const cached = app.context.SpreadsheetApp.openById(app.data.properties.SPREADSHEET_ID);
  assert.equal(cached.getSheetByName('App Plot Details'), null);
  const original = app.snapshot();
  const setup = app.context.setupBackend();
  assert.equal(setup.ok, true);
  assert.equal(app.data.batchCalls, 1);
  assert.equal(cached.getSheetByName('App Plot Details'), null, 'The built-in service deliberately still sees the pre-write workbook');
  assert.ok(app.snapshot().some(sheet => sheet.title === 'App Plot Details'));
  assert.deepEqual(app.snapshot().find(sheet => sheet.title === 'Plot Master'), original[0]);
  assert.deepEqual(app.snapshot().find(sheet => sheet.title === 'Unrelated notes'), original[1]);
  const revision = app.read().revision;
  const requestId = randomUUID();
  const result = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(result.ok, true);
  assert.equal(result.state.plots[0].financials.aggregateReceivedCash, 100.35);
  assert.equal(cached.getSheetByName('Plot Master').getRange(2, 11, 1, 1).getValues()[0][0], 100.15, 'The built-in cell read is still stale after the successful payment');
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);
  const batches = app.data.batchCalls;
  assert.equal(app.mutate('payment.save', payment(), { revision, requestId }).replayed, true);
  app.context.setupBackend();
  assert.equal(app.data.batchCalls, batches, 'Neither replay nor repeated setup duplicates an already committed change');
  assert.equal(app.read().plots[0].financials.openingReceivedCash, 100.15);
  assert.equal(app.data.spreadsheetAppReads, 1, 'Only the test itself consulted the deliberately stale built-in service');
});

test('oversized business grids are rejected before value allocation without truncating or writing', () => {
  const app = harness();
  app.data.sheets[0].maxRows = 100001;
  const before = app.snapshot();
  assert.throws(() => app.context.setupBackend(), error => error.code === 'LIMIT_REACHED');
  assert.equal(app.data.apiValueReads, 0);
  assert.equal(app.data.batchCalls, 0);
  assert.deepEqual(app.snapshot(), before);
  app.data.sheets[0].maxRows = 1000;
  app.data.sheets[1].maxRows = 200000;
  const unrelated = app.snapshot()[1];
  assert.equal(app.context.setupBackend().ok, true);
  assert.deepEqual(app.snapshot().find(sheet => sheet.title === 'Unrelated notes'), unrelated, 'Oversized unrelated tabs are not read or changed');
});

test('capacity growth stays within the read limit and insufficient receipt/audit space rejects the entire save', () => {
  const app = harness(); app.context.setupBackend();
  const initialRevision = app.read().revision;
  let operations = app.data.sheets.find(sheet => sheet.title === 'App Operations');
  const fillTo = count => {
    while (operations.values.length < count) {
      const id = 'capacity_' + operations.values.length;
      operations.values.push([id, JSON.stringify({ id, kind: 'audit-part' })]);
    }
  };
  operations.maxRows = 99500;
  fillTo(99500);
  const result = app.mutate('payment.save', payment(), { revision: initialRevision });
  assert.equal(result.ok, true);
  operations = app.data.sheets.find(sheet => sheet.title === 'App Operations');
  assert.equal(operations.maxRows, 100000);
  const growth = app.data.requests.filter(request => request.appendDimension?.sheetId === operations.id);
  assert.equal(growth.length, 1);
  assert.equal(growth[0].appendDimension.length, 500, 'Growth is capped at the remaining supported rows rather than blindly adding 1000');
  fillTo(99999); // One row remains: enough for a receipt, not its audit part.
  const before = createHash('sha256').update(JSON.stringify(app.data.sheets)).digest('hex');
  const calls = app.data.batchCalls;
  const rejected = app.mutate('payment.save', payment({ id: 'over-capacity-payment' }), { revision: result.revision });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'LIMIT_REACHED');
  assert.equal(rejected.saveStatus, 'not_committed');
  assert.equal(app.data.batchCalls, calls, 'No batch may start if its audit cannot fit');
  assert.equal(createHash('sha256').update(JSON.stringify(app.data.sheets)).digest('hex'), before);
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'App Transactions').values.length, 2);
});

test('sparse API rows preserve numeric zero, negative paise and fixed-width blank cells', () => {
  const app = harness();
  const recorded = app.data.sheets[0].values[1];
  recorded[2] = '';
  recorded[9] = 0; recorded[10] = -0.25; recorded[11] = -0.25;
  recorded[12] = 600; recorded[13] = 400.25; recorded[14] = 1000.25;
  const sparse = app.context.load_(app.context.config_(), true);
  assert.deepEqual(Array.from(sparse.snapshot.plots[0]), recorded);
  assert.equal(sparse.snapshot.plots[0].length, 20);
  assert.equal(sparse.snapshot.plots[0][9], 0);
  assert.equal(sparse.snapshot.plots[0][10], -0.25);
  assert.equal(sparse.snapshot.plots[0][2], '');
  assert.deepEqual(Array.from(sparse.snapshot.plots[0].slice(15)), ['', '', '', '', '']);
  const originalRead = app.context.Sheets.Spreadsheets.Values.batchGet;
  app.context.Sheets.Spreadsheets.Values.batchGet = function(spreadsheetId, options) {
    const result = originalRead(spreadsheetId, options);
    result.valueRanges.forEach(range => {
      const width = range.range.includes('!A1:T') ? 20 : 2;
      range.values = (range.values || []).map(row => Array.from({ length: width }, (_, index) => row[index] ?? ''));
    });
    return result;
  };
  const padded = app.context.load_(app.context.config_(), true);
  assert.equal(padded.revision, sparse.revision, 'API omission of trailing blanks must not change the business revision');
});

test('an API read failure after commit keeps the save unknown and exact retry acknowledges its receipt', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const requestId = randomUUID();
  const before = app.data.batchCalls;
  app.data.failReadAfterNextBatch = true;
  const result = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(result.ok, false);
  assert.equal(result.saveStatus, 'unknown');
  assert.equal(result.requestId, requestId);
  assert.equal(app.data.batchCalls, before + 1);
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);
  const receipts = app.data.sheets.find(sheet => sheet.title === 'App Operations').values.slice(1).map(row => JSON.parse(row[1]));
  assert.equal(receipts.filter(record => record.kind === 'receipt' && record.id === requestId).length, 1);
  const replay = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.state.plots[0].financials.paymentHistory.length, 1);
  assert.equal(app.data.batchCalls, before + 1);
});

test('a stale post-write API snapshot cannot produce a false successful acknowledgement', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const requestId = randomUUID();
  const before = app.data.batchCalls;
  app.data.staleApiAfterNextBatch = true;
  const result = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'COMMIT_NOT_VERIFIED');
  assert.equal(result.saveStatus, 'unknown');
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);
  const replay = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(replay.replayed, true);
  assert.equal(replay.state.plots[0].financials.aggregateReceivedCash, 100.35);
  assert.equal(app.data.batchCalls, before + 1);
});

test('GAS commits financial values, receipt and audit atomically; exact replay is safe', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const requestId = randomUUID();
  const result = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(result.ok, true);
  assert.equal(result.state.plots[0].financials.aggregateReceivedCash, 100.35);
  const calls = app.data.batchCalls;
  const replay = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(app.data.batchCalls, calls);
  assert.equal(replay.state.plots[0].financials.paymentHistory.length, 1);
  const afterDeployment = app.mutate('payment.save', payment(), {
    revision, requestId, signerActor: { type: 'vercel-deployment', deployment: 'replacement-deployment.vercel.app' },
  });
  assert.equal(afterDeployment.replayed, true);
  assert.equal(app.data.batchCalls, calls);
  assert.equal(app.mutate('payment.save', payment({ amount: 1 }), { revision, requestId }).code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(app.mutate('payment.save', payment({ id: 'payment-2' }), { revision }).code, 'REVISION_CONFLICT');
  assert.equal(app.data.batchCalls, calls);
  assert.ok(app.data.sheets.find(sheet => sheet.title === 'App Operations').values.some(entry => entry[0] === requestId));
});

test('target-bound retries acknowledge receipts created with the pre-upgrade business hash', () => {
  const app = harness(); app.context.setupBackend();
  const config = app.context.config_();
  const loaded = app.context.load_(config, false);
  const requestId = randomUUID();
  // This explicit alphabetical JSON is the historical receipt identity. It has
  // no target or actor and does not call the upgraded authenticate_/stable_.
  const legacyIdentity = {
    action: 'mutate', operation: 'payment.save',
    payload: { amount: 0.2, date: '2026-11-29', id: 'legacy-payment', ledger: 'primary', mode: 'Cash', note: '', plotNo: 1, reference: 'Previously committed synthetic request' },
    revision: loaded.revision,
  };
  const legacyHash = createHash('sha256').update(JSON.stringify(legacyIdentity), 'utf8').digest('hex');
  const next = Engine.applyMutation(loaded.snapshot, legacyIdentity.operation, legacyIdentity.payload, options);
  app.context.commit_(config, loaded, next, { id: requestId, hash: legacyHash, operation: legacyIdentity.operation, actor, reason: '', now });
  const before = app.snapshot();
  const batches = app.data.batchCalls;
  const receipt = app.data.sheets.find(sheet => sheet.title === 'App Operations').values.slice(1).map(row => JSON.parse(row[1])).find(record => record.id === requestId);
  assert.equal(receipt.payloadHash, legacyHash);
  const replay = app.call(legacyIdentity, { requestId, signerActor: { type: 'vercel-deployment', deployment: 'replacement-deployment.vercel.app' } });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.state.plots[0].financials.paymentHistory.length, 1);
  assert.equal(replay.state.plots[0].financials.aggregateReceivedCash, 100.35);
  assert.equal(app.data.batchCalls, batches);
  assert.deepEqual(app.snapshot(), before, 'An upgraded retry must leave the original transaction, receipt and audit unchanged');
});

test('a rejected batch leaves all records unchanged and a retry applies exactly once', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const requestId = randomUUID();
  const before = app.snapshot();
  app.data.failNextBatch = true;
  const failed = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(failed.ok, false);
  assert.equal(failed.saveStatus, 'unknown');
  assert.deepEqual(app.snapshot(), before);
  assert.equal(app.mutate('payment.save', payment(), { revision, requestId }).ok, true);
  assert.equal(app.read().plots[0].financials.paymentHistory.length, 1);
});

test('only a verified absent receipt before batch invocation can report not_committed', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const calls = app.data.batchCalls;
  const invalidId = randomUUID();
  const invalid = app.mutate('payment.save', payment({ amount: 0.001 }), { revision, requestId: invalidId });
  assert.equal(invalid.code, 'INVALID_REQUEST');
  assert.equal(invalid.saveStatus, 'not_committed');
  assert.equal(invalid.requestId, invalidId);
  assert.equal(invalid.schemaVersion, 2);
  assert.equal(invalid.spreadsheetId, app.data.properties.SPREADSHEET_ID);
  assert.equal(invalid.environment, 'test');
  assert.equal(app.data.batchCalls, calls);

  const requestId = randomUUID();
  const originalState = app.context.state_;
  app.context.state_ = function(loaded, config) {
    if (app.data.batchCalls > calls) app.context.backendError_('INVALID_REQUEST', 'Injected postcommit canonical-state validation failure');
    return originalState(loaded, config);
  };
  const failed = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(failed.code, 'INVALID_REQUEST');
  assert.equal(failed.saveStatus, 'unknown');
  assert.equal(failed.requestId, requestId);
  assert.equal(app.data.batchCalls, calls + 1);
  const operations = app.data.sheets.find(sheet => sheet.title === 'App Operations').values.slice(1).map(row => JSON.parse(row[1]));
  assert.equal(operations.filter(record => record.kind === 'receipt' && record.id === requestId).length, 1);
  assert.equal(app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10], 100.35);

  const replayFailure = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(replayFailure.code, 'INVALID_REQUEST');
  assert.equal(replayFailure.saveStatus, 'unknown');
  assert.equal(app.data.batchCalls, calls + 1);
  app.context.state_ = originalState;
  app.data.properties.WRITES_ENABLED = 'false';
  const replay = app.mutate('payment.save', payment(), { revision, requestId });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.state.capabilities.write, false);
  assert.equal(app.data.batchCalls, calls + 1);
  const disabledId = randomUUID();
  const disabled = app.mutate('payment.save', payment({ id: 'new-disabled-payment' }), { requestId: disabledId });
  assert.equal(disabled.code, 'WRITES_DISABLED');
  assert.equal(disabled.saveStatus, 'not_committed');
  assert.equal(disabled.requestId, disabledId);
});

test('manual edits change revision and receipt drift requires explicit reconciliation', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  app.data.sheets.find(sheet => sheet.title === 'Plot Master').values[1][10] = 100.2;
  assert.notEqual(app.read().revision, revision);
  assert.equal(app.mutate('payment.save', payment(), { revision }).code, 'REVISION_CONFLICT');
  const before = app.snapshot();
  assert.equal(app.mutate('payment.save', payment()).code, 'RECONCILIATION_REQUIRED');
  assert.deepEqual(app.snapshot(), before);
  assert.equal(app.mutate('opening.adjust', { plotNo: 1, openingReceivedCheque: 250.25, openingReceivedCash: 100.2, reason: 'Reviewed external correction' }).ok, true);
});

test('failed validation and disabled writes cannot mutate cells or create files', () => {
  const app = harness(); app.context.setupBackend();
  const calls = app.data.batchCalls;
  assert.equal(app.mutate('payment.save', payment({ amount: 0.001 })).code, 'INVALID_REQUEST');
  app.data.properties.WRITES_ENABLED = 'false';
  assert.equal(app.read().source.readOnly, true);
  assert.equal(app.read().capabilities.write, false);
  assert.equal(app.mutate('payment.save', payment()).code, 'WRITES_DISABLED');
  assert.equal(app.data.batchCalls, calls);
  assert.equal(app.data.fileCreates, 0);
});

test('private uploads reuse the file after a failed association and enforce active associations on download', () => {
  const app = harness(); app.context.setupBackend();
  const revision = app.read().revision;
  const requestId = randomUUID();
  const payload = { id: 'document-1', plotNo: 1, name: 'example.pdf', mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.4\nExample').toString('base64'), kind: 'document' };
  app.data.failNextBatch = true;
  assert.equal(app.mutate('document.upload', payload, { revision, requestId }).ok, false);
  assert.equal(app.data.fileCreates, 1);
  assert.equal(app.read().plots[0].client.documents.length, 0);
  assert.equal(app.mutate('document.upload', payload, { revision, requestId }).ok, true);
  assert.equal(app.data.fileCreates, 1);
  const downloaded = app.call({ action: 'readFile', documentId: 'document-1' });
  assert.equal(downloaded.ok, true);
  assert.equal(downloaded.base64, payload.base64);
  assert.equal(downloaded.mimeType, 'application/pdf');
  assert.equal(downloaded.spreadsheetId, app.data.properties.SPREADSHEET_ID);
  assert.equal(downloaded.environment, 'test');
  assert.equal(downloaded.size, Buffer.from(payload.base64, 'base64').length);
  const documents = app.data.sheets.find(sheet => sheet.title === 'App Documents');
  const savedMetadata = JSON.parse(documents.values[1][1]);
  savedMetadata.mimeType = 'image/jpeg';
  documents.values[1][1] = JSON.stringify(savedMetadata);
  assert.equal(app.call({ action: 'readFile', documentId: 'document-1' }).mimeType, 'application/pdf');
  assert.equal(app.call({ action: 'readFile', documentId: 'not-attached' }).code, 'NOT_FOUND');
  assert.equal(app.mutate('document.unlink', { id: 'document-1', plotNo: 1, reason: 'Remove association only' }).ok, true);
  assert.equal(app.call({ action: 'readFile', documentId: 'document-1' }).code, 'NOT_FOUND');
  assert.equal(app.data.files.length, 1);
});


test('new workspace lock protects data and cannot be bypassed by a caller-selected token', () => {
  const app = harness();
  app.context.setupBackend();
  app.enableInternal();
  const before = app.data.apiMetadataReads;
  assert.equal(app.context.nisargInternalRequest({ action: 'readState' }).code, 'APP_LOCKED');
  assert.equal(app.context.nisargInternalRequest({ action: 'readState', accessToken: 'x'.repeat(64) }).code, 'APP_LOCKED');
  assert.equal(app.data.apiMetadataReads, before);
  assert.equal(app.context.nisargInternalUnlock('not-the-password').code, 'INVALID_PASSWORD');
  assert.equal(app.rpc({ action: 'readState' }).ok, true);
});

test('Drive links outside the two designated folders are rejected before a save', () => {
  const app = harness(); app.context.setupBackend();
  const outsider = 'outside_drive_file_1234567890';
  const publicFile = 'public_drive_file_1234567890';
  const privateFile = 'private_drive_file_1234567890';
  app.data.files.push({ id: outsider, name: 'outside.pdf', bytes: [37,80,68,70,45], mimeType: 'application/pdf', parents: ['outside_folder_1234567890'] });
  app.data.files.push({ id: publicFile, name: 'public.pdf', bytes: [37,80,68,70,45], mimeType: 'application/pdf', parents: [app.data.properties.DEEDS_FOLDER_ID], sharing: 'anyone' });
  app.data.files.push({ id: privateFile, name: 'private.pdf', bytes: [37,80,68,70,45], mimeType: 'application/pdf', parents: [app.data.properties.DEEDS_FOLDER_ID] });
  const save = id => app.mutate('document.link', { id: 'test-' + id, plotNo: 1, name: 'Deed', url: 'https://drive.google.com/file/d/' + id + '/view', kind: 'document' });
  assert.equal(save(outsider).code, 'DOCUMENT_NOT_ALLOWED');
  assert.equal(save(publicFile).code, 'DOCUMENT_NOT_ALLOWED');
  assert.equal(save(privateFile).ok, true);
});

test('new map association archives only the prior association and never deletes files', () => {
  const app = harness(); app.context.setupBackend();
  const map1 = 'test_drive_map_1_1234567890';
  const map2 = 'test_drive_map_2_1234567890';
  for (const id of [map1, map2]) app.data.files.push({ id, bytes: [137,80,78,71,13,10,26,10], mimeType: 'image/png', name: 'map.png', parents: [app.data.properties.REFERENCE_FOLDER_ID] });
  const link1 = 'https://drive.google.com/file/d/' + map1 + '/view';
  const link2 = 'https://drive.google.com/file/d/' + map2 + '/view';
  assert.equal(app.mutate('document.link', { id: 'map-1', plotNo: 1, name: 'First map', url: link1, kind: 'map' }).ok, true);
  assert.equal(app.mutate('document.link', { id: 'map-2', plotNo: 1, name: 'Second map', url: link2, kind: 'map' }).ok, true);
  const plot = app.read().plots[0];
  assert.equal(plot.plotMapUrl, link2);
  assert.equal(plot.client.documents.length, 1);
  assert.equal(app.call({ action: 'readFile', documentId: 'map-2' }).code, 'FILE_NOT_MANAGED');
});

test('sheet text is written literally rather than interpreted as formulas', () => {
  const app = harness(); app.context.setupBackend();
  const result = app.mutate('plot.update', { plotNo: 1, client: { notes: '=IMPORTXML("https://example.com","x")' } });
  assert.equal(result.ok, true);
  const request = app.data.requests.find(item => item.updateCells?.start.sheetId === 10 && item.updateCells.start.columnIndex === 19);
  assert.equal(request.updateCells.rows[0].values[0].userEnteredValue.stringValue.startsWith('='), true);
  assert.equal(request.updateCells.rows[0].values[0].userEnteredValue.formulaValue, undefined);
});

test('runtime source is generated from the same service-free rules tested by Node', async () => {
  const original = await readFile(new URL('../backend/engine.js', import.meta.url), 'utf8');
  assert.ok(generated.endsWith(original.replace('export const NisargEngine =', 'var NisargEngine =')));
});

test('void entries remain available for audit in every canonical ledger while totals exclude them', () => {
  let snapshot = initialized();
  for (const ledger of ['primary', 'resale', 'payoutPrimary', 'payoutSecondary']) {
    snapshot = change(snapshot, 'payment.save', payment({ id: 'void-' + ledger, ledger, amount: 10 }));
    snapshot = change(snapshot, 'payment.void', { id: 'void-' + ledger, plotNo: 1, reason: 'Audit fixture' });
  }
  const state = Engine.canonicalState(snapshot, { revision: 'example', loadedAt: now, spreadsheetId: 'synthetic', environment: 'test', write: true, upload: false });
  const plot = state.plots[0];
  assert.equal(plot.financials.paymentHistory[0].status, 'void');
  assert.equal(plot.resaleData.transactions[0].status, 'void');
  assert.equal(plot.payoutSubLedger.primaryEntries[0].status, 'void');
  assert.equal(plot.payoutSubLedger.secondaryEntries[0].status, 'void');
  assert.equal(plot.payoutSubLedger.totalAmount, 0);
  assert.equal(plot.financials.aggregateReceivedCash, 100.15);
});

test('archived plots reject ordinary mutations until explicitly restored', () => {
  let snapshot = change(initialized(), 'plot.archive', { plotNo: 1, archived: true, reason: 'Archive' });
  for (const [operation, payload] of [
    ['plot.update', { plotNo: 1, client: { notes: 'Change' } }],
    ['payment.save', payment()],
    ['opening.adjust', { plotNo: 1, openingReceivedCheque: 0, openingReceivedCash: 0, reason: 'Change' }],
    ['ledger.configure', { plotNo: 1, payoutSubLedger: { title: 'Change' } }],
    ['document.link', { id: 'doc-archived', plotNo: 1, name: 'Change', url: 'https://example.com/a.pdf', kind: 'document' }],
  ]) {
    assert.throws(() => change(snapshot, operation, payload), error => error.code === 'ARCHIVED_PLOT');
  }
  snapshot = change(snapshot, 'plot.archive', { plotNo: 1, archived: false, reason: 'Restore' });
  assert.equal(change(snapshot, 'payment.save', payment()).transactions.length, 1);
});

test('valid IDs matching JavaScript prototype names cannot corrupt stored records', () => {
  const app = harness(); app.context.setupBackend();
  assert.equal(app.mutate('payment.save', payment({ id: 'constructor' })).ok, true);
  assert.equal(app.read().plots[0].financials.paymentHistory[0].id, 'constructor');
});
