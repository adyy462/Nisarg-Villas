/* Nisarg Villas backend v2. Real configuration belongs in Script Properties. */
var NISARG_MASTER_HEADERS = [
  'Plot No.', 'Owner / Client Name', 'City', 'Area (Sq.m)', 'Area (Sq.ft)',
  'Rate per Sq.Ft (₹)', 'Total Negotiated Value (₹)', 'Expected Cheque (₹)',
  'Expected Cash (₹)', 'Received Cheque (₹)', 'Received Cash (₹)',
  'Total Received (₹)', 'Balance Cheque (₹)', 'Balance Cash (₹)',
  'Total Outstanding Balance (₹)', 'Documents', 'Paid Against Plot Sub-Ledger',
  'Resale Schedule', 'Itemized Payments', 'Special Notes'
];
var NISARG_TABLES = {
  plots: 'Plot Master',
  plotDetails: 'App Plot Details',
  transactions: 'App Transactions',
  enquiries: 'App Enquiries',
  expenditures: 'App Cash Flow',
  documents: 'App Documents',
  operations: 'App Operations'
};

function backendError_(code, message) {
  var error = new Error(message);
  error.code = code;
  throw error;
}
function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function config_(requireSigningKey, properties) {
  properties = properties || PropertiesService.getScriptProperties().getProperties();
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(properties.SPREADSHEET_ID || '')) backendError_('NOT_CONFIGURED', 'The spreadsheet is not configured.');
  if (requireSigningKey !== false && !/^[a-fA-F0-9]{64}$/.test(properties.API_SECRET || '')) backendError_('NOT_CONFIGURED', 'The backend signing key is not configured.');
  if (['test', 'production'].indexOf(properties.APP_ENVIRONMENT) < 0) backendError_('NOT_CONFIGURED', 'APP_ENVIRONMENT must be test or production.');
  return {
    spreadsheetId: properties.SPREADSHEET_ID,
    secret: properties.API_SECRET,
    folderId: properties.UPLOAD_FOLDER_ID || '',
    environment: properties.APP_ENVIRONMENT,
    write: properties.WRITES_ENABLED === 'true'
  };
}
/**
 * Drive document operations are restricted to two exact, named folders:
 * the Villa Plots Layouts root and its direct-child DEEDS folder.
 * This is a server-side allowlist; it does not by itself narrow OAuth scopes.
 */
function allowedDocumentFolders_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  var valid = /^[A-Za-z0-9_-]{10,200}$/;
  var layouts = p.REFERENCE_FOLDER_ID || '';
  var deeds = p.DEEDS_FOLDER_ID || '';
  if (!valid.test(layouts) || !valid.test(deeds) || layouts === deeds) {
    backendError_('DRIVE_NOT_CONFIGURED', 'Both approved document folders must be configured.');
  }
  var folder = DriveApp.getFolderById(deeds), parents = folder.getParents(), child = false;
  while (parents.hasNext()) if (parents.next().getId() === layouts) child = true;
  if (!child) backendError_('FOLDER_MISMATCH', 'The approved deeds folder is not inside the approved layout folder.');
  return [layouts, deeds];
}
function assertApprovedDocumentFile_(fileId) {
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(fileId || '')) {
    backendError_('DOCUMENT_NOT_ALLOWED', 'Invalid Drive file identifier.');
  }
  var folders = allowedDocumentFolders_();
  var file = DriveApp.getFileById(fileId), parents = file.getParents(), approved = false;
  if (file.isTrashed()) backendError_('DOCUMENT_NOT_ALLOWED', 'Drive file is unavailable.');
  while (parents.hasNext()) if (folders.indexOf(parents.next().getId()) >= 0) approved = true;
  if (!approved) backendError_('DOCUMENT_NOT_ALLOWED', 'Only the designated plot layouts and deeds folders may be accessed.');
  var sharing = file.getSharingAccess();
  if (sharing === DriveApp.Access.ANYONE || sharing === DriveApp.Access.ANYONE_WITH_LINK) {
    backendError_('DOCUMENT_NOT_ALLOWED', 'The file must not be shared publicly.');
  }
  return file;
}
function assertApprovedLink_(url) {
  var match = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,200})\/view(?:\?.*)?$/.exec(url || '');
  if (!match) backendError_('DOCUMENT_NOT_ALLOWED', 'Only direct links to private files inside the approved folders are accepted.');
  return assertApprovedDocumentFile_(match[1]);
}
function base64url_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function digest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8).map(function(byte) {
    return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join('');
}
function stable_(value) {
  if (Array.isArray(value)) return '[' + value.map(stable_).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(function(key) { return JSON.stringify(key) + ':' + stable_(value[key]); }).join(',') + '}';
  return JSON.stringify(value);
}
function equalSignature_(a, b) {
  var mismatch = a.length ^ b.length;
  for (var i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return mismatch === 0;
}
function keys_(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) backendError_('INVALID_REQUEST', 'An object is required.');
  Object.keys(value).forEach(function(key) { if (allowed.indexOf(key) < 0) backendError_('INVALID_REQUEST', 'Unsupported request field: ' + key); });
}
function requireTarget_(target, config) {
  if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).length !== 2 ||
      !Object.prototype.hasOwnProperty.call(target, 'spreadsheetId') || !Object.prototype.hasOwnProperty.call(target, 'environment') ||
      target.spreadsheetId !== config.spreadsheetId || target.environment !== config.environment) {
    backendError_('TARGET_MISMATCH', 'The request target does not match this backend workbook and environment.');
  }
}
function requestIdentity_(envelope, payload) {
  // Preserve the historical business hash across both authenticated transports.
  // Neither the verified actor nor the independently checked target changes it.
  var identity = payload.action === 'mutate'
    ? { action: payload.action, revision: payload.revision, operation: payload.operation, payload: payload.payload }
    : payload;
  return { envelope: envelope, payload: payload, hash: digest_(stable_(identity)) };
}
function authenticate_(event, config) {
  var raw = event && event.postData && event.postData.contents;
  if (typeof raw !== 'string' || raw.length > 4500000) backendError_('AUTH_REQUIRED', 'A bounded signed request is required.');
  var envelope;
  try { envelope = JSON.parse(raw); } catch (_) { backendError_('AUTH_REQUIRED', 'Invalid signed request.'); }
  keys_(envelope, ['protocol', 'requestId', 'issuedAt', 'payload', 'signature']);
  if (envelope.protocol !== 2 || typeof envelope.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(envelope.requestId) || !Number.isSafeInteger(envelope.issuedAt) || Math.abs(Date.now() - envelope.issuedAt) > 300000 || typeof envelope.payload !== 'string' || !/^[A-Za-z0-9_-]+$/.test(envelope.payload) || typeof envelope.signature !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(envelope.signature)) {
    backendError_('AUTH_REQUIRED', 'Invalid or expired signed request.');
  }
  var message = '2.' + envelope.requestId + '.' + envelope.issuedAt + '.' + envelope.payload;
  var expected = base64url_(Utilities.computeHmacSha256Signature(message, config.secret, Utilities.Charset.UTF_8));
  if (!equalSignature_(expected, envelope.signature)) backendError_('AUTH_REQUIRED', 'Invalid request signature.');
  var payload;
  try { payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(envelope.payload)).getDataAsString('UTF-8')); }
  catch (_) { backendError_('INVALID_REQUEST', 'The authenticated payload is not valid JSON.'); }
  var allowed = payload && payload.action === 'mutate'
    ? ['action', 'revision', 'operation', 'payload', 'target', 'actor']
    : payload && payload.action === 'readFile' ? ['action', 'documentId', 'target', 'actor'] : ['action', 'target', 'actor'];
  keys_(payload, allowed);
  if (['readState', 'mutate', 'readFile'].indexOf(payload.action) < 0) backendError_('INVALID_REQUEST', 'Unsupported action.');
  requireTarget_(payload.target, config);
  keys_(payload.actor, ['type', 'deployment']);
  if (payload.actor.type !== 'vercel-deployment' || typeof payload.actor.deployment !== 'string' || !payload.actor.deployment || payload.actor.deployment.length > 300) backendError_('AUTH_REQUIRED', 'A valid signed service actor is required.');
  if (payload.action === 'mutate' && (typeof payload.revision !== 'string' || !/^[a-f0-9]{64}$/.test(payload.revision) || typeof payload.operation !== 'string' || !payload.payload || typeof payload.payload !== 'object' || Array.isArray(payload.payload))) backendError_('INVALID_REQUEST', 'A mutation requires revision, operation, and payload.');
  if (payload.action === 'readFile' && (typeof payload.documentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(payload.documentId))) backendError_('INVALID_REQUEST', 'A valid document ID is required.');
  return requestIdentity_(envelope, payload);
}
function internalOwner_(properties, allowDisabled) {
  properties = properties || PropertiesService.getScriptProperties().getProperties();
  if (!allowDisabled && properties.INTERNAL_APP_ENABLED !== 'true') backendError_('INTERNAL_APP_DISABLED', 'The internal Google application is not enabled.');
  var owner = String(properties.INTERNAL_OWNER_EMAIL || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner) || owner.length > 254) backendError_('NOT_CONFIGURED', 'The internal application owner is not configured.');
  // The authenticated identity must be the execution identity, not an
  // arbitrary visitor impersonated by an execute-as-owner deployment.
  // Staff use a versioned "execute as user accessing" web-app deployment.
  var active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  var effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  var allowed = String(properties.INTERNAL_ALLOWED_EMAILS || '').split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
  if (!active || !effective || active !== effective || (active !== owner && allowed.indexOf(active) === -1)) {
    backendError_('AUTH_REQUIRED', 'Sign in with a Google account authorized for this internal workspace.');
  }
  return { type: 'google-user', email: active, deployment: 'apps-script-internal' };
}
function guardEditorEntry_() {
  var properties = PropertiesService.getScriptProperties().getProperties();
  // Keep the editor entry points guarded after disabling an already configured
  // UI, since an earlier HTML page can still have a live google.script.run bridge.
  if (properties.INTERNAL_APP_ENABLED === 'true' || properties.INTERNAL_OWNER_EMAIL) internalOwner_(properties, true);
  return properties;
}
function authenticateInternal_(input, config, actor) {
  var serialized;
  try { serialized = JSON.stringify(input); } catch (_) { backendError_('INVALID_REQUEST', 'A bounded JSON request is required.'); }
  if (typeof serialized !== 'string' || serialized.length > 3100000) backendError_('INVALID_REQUEST', 'A bounded JSON request is required.');
  var allowed = input && input.action === 'mutate'
    ? ['action', 'requestId', 'revision', 'operation', 'payload', 'target']
    : input && input.action === 'readFile' ? ['action', 'documentId', 'target'] : ['action', 'target'];
  keys_(input, allowed);
  if (['readState', 'mutate', 'readFile'].indexOf(input.action) < 0) backendError_('INVALID_REQUEST', 'Unsupported action.');
  // The first owner-authorized read discovers the configured source. Every
  // write/file read is pinned to the source already accepted by the frontend.
  if (input.action !== 'readState' || Object.prototype.hasOwnProperty.call(input, 'target')) requireTarget_(input.target, config);
  var payload = { action: input.action, target: { spreadsheetId: config.spreadsheetId, environment: config.environment }, actor: actor };
  var requestId = input.requestId || Utilities.getUuid();
  if (input.action === 'mutate') {
    if (typeof input.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(input.requestId) || typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision) || typeof input.operation !== 'string' || !input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) backendError_('INVALID_REQUEST', 'A mutation requires request ID, revision, operation, and payload.');
    payload.revision = input.revision; payload.operation = input.operation; payload.payload = input.payload;
  } else if (input.action === 'readFile') {
    if (typeof input.documentId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.documentId)) backendError_('INVALID_REQUEST', 'A valid document ID is required.');
    payload.documentId = input.documentId;
  }
  return requestIdentity_({ requestId: requestId }, payload);
}
function withLock_(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) backendError_('BUSY', 'Another save is finishing. Retry the same request.');
  try { return work(); } finally { lock.releaseLock(); }
}
function trimRows_(values) {
  var output = values.slice();
  while (output.length > 1 && output[output.length - 1].every(function(cell) { return cell === ''; })) output.pop();
  return output;
}
function tableValues_(range, columns) {
  // Values API omits trailing empty rows/cells. Restore the fixed-width schema
  // used by validation and revision fingerprints; never coerce numbers to text.
  var values = range.values || [];
  if (!Array.isArray(values)) backendError_('INVALID_STATE', 'The Sheets API returned invalid table values.');
  if (values.length > 100000) backendError_('LIMIT_REACHED', 'This table needs archiving or pagination before more records can be processed.');
  if (!values.length) values = [[]];
  return trimRows_(values.map(function(row) {
    if (!Array.isArray(row) || row.length > columns) backendError_('INVALID_STATE', 'The Sheets API returned an invalid table width.');
    return Array.from({ length: columns }, function(_, column) { return row[column] === undefined || row[column] === null ? '' : row[column]; });
  }));
}
function headers_(values, expected, title) {
  if (!values.length || expected.some(function(header, index) { return values[0][index] !== header; })) backendError_('SCHEMA_MISMATCH', 'Unexpected headers in ' + title + '. Existing cells were not changed.');
}
function revision_(tables) {
  return digest_(stable_(Object.keys(NISARG_TABLES).filter(function(key) { return key !== 'operations'; }).map(function(key) {
    return [NISARG_TABLES[key], trimRows_(tables[key].values)];
  })));
}
function records_(values, title) {
  var output = [];
  var ids = Object.create(null);
  values.slice(1).forEach(function(row) {
    if (row[0] === '' && row[1] === '') return;
    if (typeof row[0] !== 'string' || typeof row[1] !== 'string' || !row[0] || !row[1] || row[1].length > 50000 || ids[row[0]]) backendError_('INVALID_STATE', 'Malformed or duplicate app record in ' + title + '.');
    var record;
    try { record = JSON.parse(row[1]); } catch (_) { backendError_('INVALID_STATE', 'Invalid stored JSON in ' + title + '.'); }
    if (!record || typeof record !== 'object' || Array.isArray(record) || record.id !== row[0]) backendError_('INVALID_STATE', 'Stored record ID does not match its row in ' + title + '.');
    ids[row[0]] = true; output.push(record);
  });
  return output;
}
function load_(config, allowMissing) {
  // Use the same API for reads and atomic writes. SpreadsheetApp's cached
  // metadata/values can remain stale after an advanced-service batchUpdate.
  var metadata = Sheets.Spreadsheets.get(config.spreadsheetId, {
    fields: 'spreadsheetId,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))'
  });
  if (metadata.spreadsheetId !== config.spreadsheetId || !Array.isArray(metadata.sheets)) backendError_('INVALID_STATE', 'The Sheets API returned unexpected workbook metadata.');
  var sheets = metadata.sheets.map(function(sheet) { return sheet.properties; });
  var tables = {};
  var existingKeys = [];
  Object.keys(NISARG_TABLES).forEach(function(key) {
    var title = NISARG_TABLES[key];
    var sheet = sheets.find(function(item) { return item.title === title; });
    var expected = key === 'plots' ? NISARG_MASTER_HEADERS : ['ID', 'JSON'];
    if (!sheet && (!allowMissing || key === 'plots')) backendError_('SETUP_REQUIRED', 'Missing ' + title + '. Run setupBackend from the editor.');
    if (sheet && (!sheet.gridProperties || sheet.gridProperties.columnCount < expected.length || !Number.isSafeInteger(sheet.gridProperties.rowCount) || sheet.gridProperties.rowCount < 1)) backendError_('SCHEMA_MISMATCH', 'Unexpected grid dimensions in ' + title + '.');
    // Bound the request before allocating values. Reject oversized allocated
    // grids rather than silently truncating data that may exist below the limit.
    if (sheet && sheet.gridProperties.rowCount > 100000) backendError_('LIMIT_REACHED', title + ' exceeds the supported 100,000 allocated rows. Review its grid size or paginate before processing.');
    tables[key] = { title: title, sheet: sheet || null, sheetId: sheet ? sheet.sheetId : null, values: [expected.slice()], maxRows: sheet ? sheet.gridProperties.rowCount : 1000 };
    if (sheet) existingKeys.push(key);
  });
  var result = Sheets.Spreadsheets.Values.batchGet(config.spreadsheetId, {
    ranges: existingKeys.map(function(key) { return "'" + tables[key].title.replace(/'/g, "''") + "'!A1:" + (key === 'plots' ? 'T' : 'B') + tables[key].maxRows; }),
    majorDimension: 'ROWS', valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
  });
  if (result.spreadsheetId !== config.spreadsheetId || !Array.isArray(result.valueRanges) || result.valueRanges.length !== existingKeys.length) backendError_('INVALID_STATE', 'The Sheets API returned an incomplete workbook read.');
  existingKeys.forEach(function(key, index) {
    var expected = key === 'plots' ? NISARG_MASTER_HEADERS : ['ID', 'JSON'];
    var range = result.valueRanges[index];
    if (!range || range.majorDimension !== 'ROWS') backendError_('INVALID_STATE', 'The Sheets API returned an unexpected table orientation.');
    tables[key].values = tableValues_(range, expected.length);
    headers_(tables[key].values, expected, tables[key].title);
  });
  var snapshot = { plots: tables.plots.values.slice(1).filter(function(row) { return row.some(function(cell) { return cell !== ''; }); }).map(function(row) { return row.slice(); }) };
  NisargEngine.TABLE_KEYS.forEach(function(key) { snapshot[key] = records_(tables[key].values, tables[key].title); });
  var operations = records_(tables.operations.values, tables.operations.title);
  return { sheetIds: sheets.map(function(sheet) { return sheet.sheetId; }), tables: tables, snapshot: snapshot, operations: operations, revision: revision_(tables) };
}
function state_(loaded, config) {
  return NisargEngine.canonicalState(loaded.snapshot, {
    spreadsheetId: config.spreadsheetId, revision: loaded.revision,
    loadedAt: new Date().toISOString(), environment: config.environment,
    write: config.write, upload: !!config.folderId
  });
}
function cell_(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return { userEnteredValue: { numberValue: value } };
  if (typeof value === 'string') return { userEnteredValue: { stringValue: value } };
  backendError_('INVALID_STATE', 'Only literal text or finite numeric cell values may be written.');
}
function setCells_(requests, sheetId, rowIndex, columnIndex, values) {
  requests.push({ updateCells: {
    start: { sheetId: sheetId, rowIndex: rowIndex, columnIndex: columnIndex },
    rows: [{ values: values.map(cell_) }], fields: 'userEnteredValue'
  } });
}
function plan_(loaded, next, allowCreate) {
  var requests = [];
  var tables = {};
  var usedIds = loaded.sheetIds.slice();
  Object.keys(NISARG_TABLES).forEach(function(key) {
    var original = loaded.tables[key];
    var table = { title: original.title, sheetId: original.sheetId, maxRows: original.maxRows, values: original.values.map(function(row) { return row.slice(); }) };
    if (!original.sheet) {
      if (!allowCreate) backendError_('SETUP_REQUIRED', 'An app table is missing.');
      do { table.sheetId = Math.floor(Math.random() * 2000000000) + 1; } while (usedIds.indexOf(table.sheetId) >= 0);
      usedIds.push(table.sheetId);
      requests.push({ addSheet: { properties: { sheetId: table.sheetId, title: table.title, gridProperties: { rowCount: 1000, columnCount: 2 }, hidden: key === 'operations' } } });
      setCells_(requests, table.sheetId, 0, 0, ['ID', 'JSON']);
    }
    tables[key] = table;
  });
  function capacity(table, rowIndex) {
    if (rowIndex >= 100000) backendError_('LIMIT_REACHED', table.title + ' has no supported rows remaining for this operation and its audit. Archive or paginate before saving.');
    if (rowIndex < table.maxRows) return;
    var additional = Math.min(100000 - table.maxRows, Math.max(1000, rowIndex - table.maxRows + 1));
    requests.push({ appendDimension: { sheetId: table.sheetId, dimension: 'ROWS', length: additional } });
    table.maxRows += additional;
  }
  next.plots.forEach(function(row) {
    var table = tables.plots;
    var index = table.values.findIndex(function(existing, i) { return i > 0 && existing[0] === row[0]; });
    if (index < 0) {
      index = table.values.length; capacity(table, index); table.values.push(row.slice());
      setCells_(requests, table.sheetId, index, 0, row);
    } else {
      var before = table.values[index];
      row.forEach(function(value, column) {
        if (value !== before[column]) setCells_(requests, table.sheetId, index, column, [value]);
      });
      table.values[index] = row.slice();
    }
  });
  NisargEngine.TABLE_KEYS.forEach(function(key) {
    next[key].forEach(function(record) {
      var table = tables[key];
      var index = table.values.findIndex(function(row, i) { return i > 0 && row[0] === record.id; });
      var serialized = JSON.stringify(record);
      if (serialized.length > 45000) backendError_('INVALID_REQUEST', 'A record exceeds the supported cell size. Split its metadata before saving.');
      var same = index >= 0 && JSON.stringify(JSON.parse(table.values[index][1])) === serialized;
      if (same) return;
      if (index < 0) { index = table.values.length; capacity(table, index); table.values.push([record.id, serialized]); }
      else table.values[index] = [record.id, serialized];
      setCells_(requests, table.sheetId, index, 0, [record.id, serialized]);
    });
  });
  return { requests: requests, tables: tables, nextRevision: revision_(tables), capacity: capacity };
}
function appendOperation_(plan, record) {
  var table = plan.tables.operations;
  var rowIndex = table.values.length;
  var serialized = JSON.stringify(record);
  if (serialized.length > 45000) backendError_('INVALID_REQUEST', 'The operation receipt exceeds the supported size.');
  plan.capacity(table, rowIndex);
  table.values.push([record.id, serialized]);
  setCells_(plan.requests, table.sheetId, rowIndex, 0, [record.id, serialized]);
}
function commit_(config, loaded, next, operation, beforeBatch) {
  var plan = plan_(loaded, next, !!operation.setup);
  if (operation.setup && !plan.requests.length) return state_(loaded, config);
  var audit = JSON.stringify({
    requestId: operation.id, operation: operation.operation, actor: operation.actor,
    reason: operation.reason || '', changes: NisargEngine.auditChanges(loaded.snapshot, next)
  });
  var partCount = Math.ceil(audit.length / 8000);
  appendOperation_(plan, {
    id: operation.id, kind: 'receipt', payloadHash: operation.hash, operation: operation.operation,
    actor: operation.actor, beforeRevision: loaded.revision, afterRevision: plan.nextRevision,
    appliedAt: operation.now, auditParts: partCount, schemaVersion: 2
  });
  for (var part = 0; part < partCount; part++) appendOperation_(plan, {
    id: operation.id + '-audit-' + part, kind: 'audit-part', requestId: operation.id,
    index: part, count: partCount, text: audit.slice(part * 8000, (part + 1) * 8000)
  });
  // From this boundary onward, a transport or read failure cannot prove that
  // the atomic Sheet write did not commit. The caller must retain its request ID.
  if (beforeBatch) beforeBatch();
  Sheets.Spreadsheets.batchUpdate({ requests: plan.requests }, config.spreadsheetId);
  var persisted = load_(config, false);
  var receipt = persisted.operations.find(function(record) { return record.id === operation.id; });
  if (!receipt || receipt.kind !== 'receipt' || receipt.payloadHash !== operation.hash || receipt.afterRevision !== plan.nextRevision || persisted.revision !== plan.nextRevision) {
    backendError_('COMMIT_NOT_VERIFIED', 'The save was submitted but its latest Sheet state could not be verified. Retry the same request to check its durable receipt.');
  }
  return state_(persisted, config);
}
function upload_(config, auth) {
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(config.folderId)) backendError_('UPLOAD_NOT_CONFIGURED', 'A private upload folder must be configured.');
  var file = NisargEngine.validateFile(auth.payload.payload);
  if (allowedDocumentFolders_().indexOf(config.folderId) < 0) {
    backendError_('UPLOAD_NOT_CONFIGURED', 'The upload folder must be one of the two designated private Drive folders.');
  }
  var folder = DriveApp.getFolderById(config.folderId);
  var sharing = folder.getSharingAccess();
  if (sharing === DriveApp.Access.ANYONE || sharing === DriveApp.Access.ANYONE_WITH_LINK) backendError_('UPLOAD_NOT_CONFIGURED', 'The upload folder must not be publicly shared.');
  var marker = 'nisarg-v2:' + auth.envelope.requestId + ':' + auth.hash;
  var existing = Drive.Files.list({
    q: "'" + config.folderId + "' in parents and trashed = false",
    fields: 'files(id,name,mimeType,size,description),nextPageToken', pageSize: 1000
  });
  var match = (existing.files || []).filter(function(item) { return item.description === marker; });
  var page = existing.nextPageToken;
  while (!match.length && page) {
    existing = Drive.Files.list({ q: "'" + config.folderId + "' in parents and trashed = false", fields: 'files(id,name,mimeType,size,description),nextPageToken', pageSize: 1000, pageToken: page });
    match = (existing.files || []).filter(function(item) { return item.description === marker; });
    page = existing.nextPageToken;
  }
  var saved;
  if (match.length) {
    saved = match[0];
    if (saved.mimeType !== file.mimeType || Number(saved.size) !== file.size) backendError_('INVALID_STATE', 'A prior upload with this request ID has unexpected file metadata.');
  } else {
    var signedBytes = file.bytes.map(function(byte) { return byte > 127 ? byte - 256 : byte; });
    saved = Drive.Files.create({
      name: file.name, mimeType: file.mimeType, parents: [config.folderId], description: marker
    }, Utilities.newBlob(signedBytes, file.mimeType, file.name), { fields: 'id,name,mimeType,size' });
  }
  return { fileId: saved.id, url: 'https://drive.google.com/file/d/' + saved.id + '/view' };
}
function readFile_(loaded, config, documentId) {
  NisargEngine.validateSnapshot(loaded.snapshot);
  var record = loaded.snapshot.documents.find(function(item) { return item.id === documentId && !item.archived; });
  if (!record) backendError_('NOT_FOUND', 'Active document association not found.');
  if (!record.fileId) backendError_('FILE_NOT_MANAGED', 'This document is an external HTTPS link.');
  var file = assertApprovedDocumentFile_(record.fileId);
  if (file.isTrashed()) backendError_('NOT_FOUND', 'The attached file is no longer available.');
  if (file.getSize() > 2 * 1024 * 1024) backendError_('FILE_TOO_LARGE', 'The attached file exceeds the download limit.');
  var blob = file.getBlob();
  var bytes = blob.getBytes();
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) backendError_('FILE_TOO_LARGE', 'The actual file contents are empty or exceed the download limit.');
  var encoded = Utilities.base64Encode(bytes);
  var validated = NisargEngine.validateFile({ name: record.name, mimeType: blob.getContentType(), base64: encoded, kind: record.kind });
  return {
    ok: true, schemaVersion: 2, spreadsheetId: config.spreadsheetId, environment: config.environment,
    documentId: record.id, name: record.name, mimeType: validated.mimeType,
    base64: encoded, size: validated.size
  };
}
function handleSignedRequest_(event, outcome) {
  var config = config_();
  var auth = authenticate_(event, config);
  return executeAuthenticated_(config, auth, outcome);
}
function executeAuthenticated_(config, auth, outcome) {
  outcome = outcome || {};
  if (auth.payload.action === 'mutate') {
    outcome.requestId = auth.envelope.requestId;
    outcome.spreadsheetId = config.spreadsheetId;
    outcome.environment = config.environment;
    outcome.saveStatus = 'unknown';
  }
  return withLock_(function() {
    var loaded = load_(config, false);
    if (auth.payload.action === 'readState') return state_(loaded, config);
    if (auth.payload.action === 'readFile') return readFile_(loaded, config, auth.payload.documentId);
    var receipt = loaded.operations.find(function(item) { return item.id === auth.envelope.requestId; });
    if (receipt) {
      if (receipt.kind !== 'receipt' || receipt.payloadHash !== auth.hash) backendError_('IDEMPOTENCY_CONFLICT', 'This request ID was already used for a different request.');
      var replayState = state_(loaded, config);
      return { ok: true, schemaVersion: 2, spreadsheetId: config.spreadsheetId, requestId: auth.envelope.requestId, revision: replayState.revision, replayed: true, state: replayState };
    }
    // The lock is held and no durable receipt exists for this exact ID. Only
    // failures before batchUpdate starts can be called definitively uncommitted.
    outcome.saveStatus = 'not_committed';
    if (!config.write) backendError_('WRITES_DISABLED', 'Saving is temporarily disabled.');
    if (auth.payload.revision !== loaded.revision) backendError_('REVISION_CONFLICT', 'The Sheet changed after this form was opened. Refresh and review your draft before saving.');
    var options = { now: new Date().toISOString(), actor: auth.payload.actor };
    if (auth.payload.operation === 'document.upload') {
      // Complete all business validation before creating a Drive file.
      NisargEngine.applyMutation(loaded.snapshot, auth.payload.operation, auth.payload.payload, {
        now: options.now, actor: options.actor,
        file: { fileId: 'validated_pending_file', url: 'https://drive.google.com/file/d/validated_pending_file/view' }
      });
      options.file = upload_(config, auth);
    }
    // Do not accept an arbitrary Drive link just because it is HTTPS.
    // Every new document link must refer to a file directly inside the
    // designated layouts folder or its immediate DEEDS subfolder.
    if (auth.payload.operation === 'document.link') {
      assertApprovedLink_(auth.payload.payload.url);
    }
    var next = NisargEngine.applyMutation(loaded.snapshot, auth.payload.operation, auth.payload.payload, options);
    var state = commit_(config, loaded, next, {
      id: auth.envelope.requestId, hash: auth.hash, operation: auth.payload.operation,
      actor: auth.payload.actor, reason: auth.payload.payload.reason || '', now: options.now
    }, function() { outcome.saveStatus = 'unknown'; });
    return { ok: true, schemaVersion: 2, spreadsheetId: config.spreadsheetId, requestId: auth.envelope.requestId, revision: state.revision, state: state };
  });
}

function doGet(event) {
  if (event && event.parameter && event.parameter.app === '1') {
    internalOwner_();
    return HtmlService.createHtmlOutputFromFile('Index').setTitle('Nisarg Villas').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  return jsonOutput_({ ok: true, service: 'Nisarg Villas authenticated backend', schemaVersion: 2, authenticationRequired: true });
}
function requestError_(error, outcome) {
  var known = typeof error.code === 'string';
  console.error('Backend request failed', known ? error.code : 'BACKEND_FAILURE');
  var result = { ok: false, schemaVersion: 2, code: known ? error.code : 'BACKEND_FAILURE', error: known ? error.message : 'The backend could not finish this operation. Retry the same request; do not create a duplicate.' };
  if (outcome.requestId) {
    result.requestId = outcome.requestId;
    result.spreadsheetId = outcome.spreadsheetId;
    result.environment = outcome.environment;
    result.saveStatus = outcome.saveStatus;
  }
  return result;
}
function doPost(event) {
  var outcome = {};
  try { return jsonOutput_(handleSignedRequest_(event, outcome)); }
  catch (error) { return jsonOutput_(requestError_(error, outcome)); }
}
/** One-time owner-only setup: place a fresh password in the temporary
 * APP_INITIAL_PASSWORD Script Property, run this function, and verify that
 * the temporary property has been deleted. Never commit passwords to GitHub. */
function nisargProvisionAppPassword() {
  var props = PropertiesService.getScriptProperties();
  var settings = props.getProperties();
  var actor = internalOwner_(settings, true);
  var owner = String(settings.INTERNAL_OWNER_EMAIL || '').trim().toLowerCase();
  if (actor.email !== owner) backendError_('AUTH_REQUIRED', 'Only the project owner can set the workspace password.');
  var password = settings.APP_INITIAL_PASSWORD;
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    backendError_('PASSWORD_INVALID', 'Set APP_INITIAL_PASSWORD to a password of 10-128 characters first.');
  }
  var salt = Utilities.getUuid() + Utilities.getUuid();
  props.setProperties({
    APP_PASSWORD_SALT: salt,
    APP_PASSWORD_HASH: digest_(salt + ':' + password)
  }, false);
  props.deleteProperty('APP_INITIAL_PASSWORD');
  console.log('App password verifier installed; temporary password property deleted.');
  return { ok: true };
}

function nisargVerifyUnlock_(email, token) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token || '')) backendError_('APP_LOCKED', 'Unlock the workspace first.');
  var key = 'nv-access-' + digest_(email + ':' + token);
  if (CacheService.getScriptCache().get(key) !== 'unlocked') backendError_('APP_LOCKED', 'The app was locked or the session expired. Unlock again.');
  // Sliding window; only the server, never the client, extends the session.
  CacheService.getScriptCache().put(key, 'unlocked', 1800);
}

function nisargInternalUnlock(password) {
  try {
    var actor = internalOwner_(), props = PropertiesService.getScriptProperties().getProperties();
    var salt = props.APP_PASSWORD_SALT || '', expected = props.APP_PASSWORD_HASH || '';
    if (!/^[A-Za-z0-9_-]{32,100}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expected)) {
      backendError_('PASSWORD_NOT_CONFIGURED', 'App password protection has not been initialized by the owner.');
    }
    if (typeof password !== 'string' || password.length < 1 || password.length > 128) backendError_('INVALID_PASSWORD', 'Enter the workspace password.');
    var cache = CacheService.getScriptCache(), attemptsKey = 'nv-fails-' + digest_(actor.email);
    var attempts = Number(cache.get(attemptsKey) || '0');
    if (attempts >= 6) backendError_('TOO_MANY_ATTEMPTS', 'Too many attempts. Try again after 15 minutes.');
    if (!equalSignature_(digest_(salt + ':' + password), expected)) {
      cache.put(attemptsKey, String(attempts + 1), 900);
      backendError_('INVALID_PASSWORD', 'Incorrect workspace password.');
    }
    cache.remove(attemptsKey);
    var token = Utilities.getUuid().replace(/-/g,'') + Utilities.getUuid().replace(/-/g,'');
    cache.put('nv-access-' + digest_(actor.email + ':' + token), 'unlocked', 1800);
    return { ok: true, accessToken: token, expiresInSeconds: 1800 };
  } catch (error) { return requestError_(error, {}); }
}

/** Business RPC requires both verified Google identity and a short-lived unlock token. */
function nisargInternalRequest(input) {
  var outcome = {};
  try {
    var properties = PropertiesService.getScriptProperties().getProperties();
    var actor = internalOwner_(properties, false);
    if (!input || typeof input !== 'object' || typeof input.accessToken !== 'string') {
      backendError_('APP_LOCKED', 'Unlock this workspace before requesting data.');
    }
    nisargVerifyUnlock_(actor.email, input.accessToken);
    var clean = Object.assign({}, input);
    delete clean.accessToken;
    var config = config_(false, properties);
    var auth = authenticateInternal_(clean, config, actor);
    return executeAuthenticated_(config, auth, outcome);
  }
  catch (error) { return requestError_(error, outcome); }
}

/** Run manually from the editor once, with the correct workbook configured. */
function setupBackend() {
  var properties = guardEditorEntry_();
  var config = config_(undefined, properties);
  return withLock_(function() {
    var loaded = load_(config, true);
    var now = new Date().toISOString();
    var initialized = NisargEngine.initialize(loaded.snapshot, now);
    var result = commit_(config, loaded, initialized, {
      id: 'setup-' + Utilities.getUuid(), hash: digest_('setup-v2'), setup: true,
      operation: 'setup', actor: { type: 'script-editor', deployment: 'manual-setup' }, now: now
    });
    console.log(JSON.stringify({ ok: true, schemaVersion: 2, environment: config.environment, plotCount: result.plots.length, initialized: true }));
    return { ok: true, schemaVersion: 2, environment: config.environment, plotCount: result.plots.length, revision: result.revision };
  });
}

/** Configuration check; does not write cells, create files, or expose secrets. */
function backendHealth() {
  var properties = guardEditorEntry_();
  var config = config_(undefined, properties);
  var loaded = load_(config, false);
  var state = state_(loaded, config);
  return { ok: true, schemaVersion: 2, environment: config.environment, plotCount: state.plots.length, writesEnabled: config.write, uploadConfigured: !!config.folderId, revision: state.revision };
}
