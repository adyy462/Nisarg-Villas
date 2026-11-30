/**
 * Nisarg Villas historical import (owner-operated migration, not a public RPC).
 * Install alongside Code.gs and Engine.gs in the SAME Apps Script project.
 * It expects a sheet named "Import Staging" copied from the private review workbook.
 * DO NOT copy this code into a separate Apps Script project.
 */
function nisargImportHistoricalReceiptsFromStaging() {
  var properties = guardEditorEntry_();
  var config = config_(false, properties);
  if (properties.HISTORICAL_IMPORT_APPROVED !== 'true') {
    backendError_('IMPORT_NOT_APPROVED', 'Set HISTORICAL_IMPORT_APPROVED=true only after reviewing the staging sheet and backup.');
  }
  if (!config.write) backendError_('WRITES_DISABLED', 'The workbook is not enabled for saving.');
  return withLock_(function() {
    var loaded = load_(config, false);
    var snapshot = JSON.parse(JSON.stringify(loaded.snapshot));
    var values = Sheets.Spreadsheets.Values.get(
      config.spreadsheetId, "'Import Staging'!A1:J300",
      { valueRenderOption: 'UNFORMATTED_VALUE' }
    ).values || [];
    var headers = ['Record ID','Plot No','Mode','Date (YYYY-MM-DD)','Date label / source note',
      'Amount INR','Disposition','Source Excel Row','Source file','Review comments'];
    if (!values.length || headers.some(function(h, index) { return values[0][index] !== h; })) {
      backendError_('IMPORT_SCHEMA', 'The Import Staging header does not match the reviewed Excel export.');
    }
    var sourceRows = values.slice(1).filter(function(r) { return r[0] !== '' && r[0] !== undefined; });
    if (sourceRows.length < 120 || sourceRows.length > 200) {
      backendError_('IMPORT_REVIEW', 'The review expects the complete historical receipt staging, not a partial paste.');
    }
    var previously = loaded.operations.find(function(op) { return op.id === 'import-historical-20261130' && op.kind === 'receipt'; });
    var inputHash = digest_(stable_(sourceRows)); // Retained stable source hash for idempotent migration.
    if (previously) {
      if (previously.payloadHash !== inputHash) backendError_('IMPORT_CONFLICT', 'This migration ID was already committed with different staging data.');
      return { ok: true, alreadyImported: true, count: 0, revision: loaded.revision };
    }
    var actor = internalOwner_(properties, false);
    var now = new Date().toISOString();
    var additions = Object.create(null);
    var importCount = 0;
    var reviewCount = 0;
    var otherCount = 0;
    var seen = Object.create(null);
    sourceRows.forEach(function(r) {
      var recordId = r[0], plotNo = Number(r[1]), mode = String(r[2] || ''),
        paymentDate = String(r[3] || ''), amount = Number(r[5]), disposition = r[6];
      if (!/^xl20261130-p[0-9]+-(cheque|cash)-r[0-9]+$/.test(recordId) || seen[recordId]) {
        backendError_('IMPORT_SCHEMA', 'A source transaction ID is invalid or duplicated.');
      }
      seen[recordId] = true;
      if (!snapshot.plots.some(function(plot) { return plot[0] === plotNo; })) {
        backendError_('IMPORT_SCHEMA', 'A transaction refers to an unknown plot.');
      }
      if (disposition !== 'IMPORT DATED') {
        if (disposition !== 'OPENING - UNDATED' && disposition !== 'DO NOT POST - REVIEW') {
          backendError_('IMPORT_SCHEMA', 'Unknown import disposition in staging.');
        }
        if (disposition === 'DO NOT POST - REVIEW' && plotNo !== 11) {
          backendError_('IMPORT_SCHEMA', 'An unexpected plot review exception needs manual review.');
        }
        if (disposition === 'DO NOT POST - REVIEW') reviewCount++;
        else otherCount++;
        return;
      }
      var candidate = NisargEngine.validatePayload('payment.save', {
        id: recordId, plotNo: plotNo, ledger: 'primary', date: paymentDate,
        mode: mode, amount: amount,
        reference: 'Historical Excel row ' + String(r[7]),
        note: 'Verified source date and amount; imported from NISARG VILLAS PLOT DETAILS.xlsx'
      });
      if (snapshot.transactions.some(function(t) { return t.id === candidate.id; })) {
        backendError_('IMPORT_CONFLICT', 'An imported record ID is already in use.');
      }
      var detail = snapshot.plotDetails.find(function(d) { return d.plotNo === plotNo; });
      if (!detail || detail.archived) backendError_('IMPORT_CONFLICT', 'The target plot is missing or archived.');
      snapshot.transactions.push(Object.assign({}, candidate, {
        status: 'active', createdAt: now, updatedAt: now, updatedBy: actor,
        provenance: 'excel-2026-11-30'
      }));
      if (!additions[plotNo]) additions[plotNo] = { Cheque: 0, Cash: 0 };
      additions[plotNo][mode] = NisargEngine.safeSum([
        NisargEngine.paise(additions[plotNo][mode]), NisargEngine.paise(amount)
      ]) / 100;
      importCount++;
    });
    if (importCount !== 129 || reviewCount !== 1 || otherCount !== 3) {
      backendError_('IMPORT_REVIEW', 'The import counts differ from the verified source.');
    }
    Object.keys(additions).forEach(function(plotNumber) {
      var plotNo = Number(plotNumber);
      var detail = snapshot.plotDetails.find(function(d) { return d.plotNo === plotNo; });
      detail.openingReceivedCheque = NisargEngine.safeSum([
        NisargEngine.paise(detail.openingReceivedCheque),
        -NisargEngine.paise(additions[plotNo].Cheque)
      ]) / 100;
      detail.openingReceivedCash = NisargEngine.safeSum([
        NisargEngine.paise(detail.openingReceivedCash),
        -NisargEngine.paise(additions[plotNo].Cash)
      ]) / 100;
      detail.updatedAt = now;
      detail.updatedBy = actor;
      if (detail.openingReceivedCheque < 0 || detail.openingReceivedCash < 0) {
        backendError_('IMPORT_REVIEW', 'The source installments exceed a recorded opening balance. No records were written.');
      }
    });
    var eleven = snapshot.plots.find(function(row) { return row[0] === 11; });
    var flaggedEntry = sourceRows.find(function(row) { return row[6] === 'DO NOT POST - REVIEW'; });
    var flag = 'Excel review: cash entry at original row ' + String(flaggedEntry[7]) +
      ' dated ' + String(flaggedEntry[3]) + ', amount Rs ' + String(flaggedEntry[5]) +
      ', remains UNPOSTED as instructed. The owner may edit/reconcile this later.';
    if (eleven[19].indexOf(flag) < 0) eleven[19] = [eleven[19], flag].filter(Boolean).join('\n');
    // Import the separate Plot 11 payout (not buyer-receipt) ledger.
    var payoutTable = Sheets.Spreadsheets.Values.get(config.spreadsheetId,
      "'Plot 11 Payouts'!A1:G30", { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
    var payoutHeader = ['Record ID','Plot','Ledger','Date','Amount INR','Source Excel Row','Note'];
    if (!payoutTable.length || payoutHeader.some(function(h, i) { return payoutTable[0][i] !== h; })) {
      backendError_('IMPORT_SCHEMA', 'The separate Plot 11 payout staging table is missing or changed.');
    }
    var payoutCount = 0;
    payoutTable.slice(1).filter(function(row) { return row[0]; }).forEach(function(row) {
      var ledger = row[2] === 'Primary payout' ? 'payoutPrimary' :
        row[2] === 'Secondary payout' ? 'payoutSecondary' : '';
      if (Number(row[1]) !== 11 || !ledger) backendError_('IMPORT_SCHEMA', 'Unexpected payout entry.');
      var item = NisargEngine.validatePayload('payment.save', {
        id: String(row[0]), plotNo: 11, ledger: ledger, date: String(row[3]),
        mode: 'Cash', amount: Number(row[4]), reference: 'Excel row ' + String(row[5]),
        note: String(row[6] || '') + ' — payout, not incoming buyer receipt'
      });
      if (snapshot.transactions.some(function(t) { return t.id === item.id; })) {
        backendError_('IMPORT_CONFLICT', 'A payout entry ID already exists.');
      }
      snapshot.transactions.push(Object.assign({}, item, { status: 'active',
        createdAt: now, updatedAt: now, updatedBy: actor,
        provenance: 'excel-2026-11-30-payout' }));
      payoutCount++;
    });
    if (payoutCount !== 12) backendError_('IMPORT_REVIEW', 'Expected 12 payout entries, including secondary entries.');
    // Buyer names and financial allocations remain in the PRIVATE staging
    // spreadsheet, never in public GitHub source. Validate all three ledgers.
    var privateConfigs = Sheets.Spreadsheets.Values.get(config.spreadsheetId,
      "'Special Ledgers'!A1:D12", { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
    var configHeader = ['Plot No','Configuration key','JSON payload','Review status'];
    if (!privateConfigs.length || configHeader.some(function(h,i) { return privateConfigs[0][i] !== h; })) {
      backendError_('IMPORT_SCHEMA', 'The private Special Ledgers source is missing or its headers were changed.');
    }
    var configured = Object.create(null), configuredCount = 0;
    privateConfigs.slice(1).filter(function(row) { return row[0]; }).forEach(function(row) {
      var plotNo = Number(row[0]), key = String(row[1]);
      var acceptable = (plotNo === 11 && key === 'payoutSubLedger') ||
        (plotNo === 16 && key === 'resaleData') ||
        (plotNo === 29 && key === 'avinyaCrossAccount');
      if (!acceptable || configured[key]) backendError_('IMPORT_SCHEMA', 'A special ledger is unexpected or duplicated.');
      var privatePayload;
      try { privatePayload = JSON.parse(String(row[2])); }
      catch (_) { backendError_('IMPORT_SCHEMA', 'A private ledger payload is not valid JSON.'); }
      var submitted = { plotNo: plotNo };
      submitted[key] = privatePayload;
      var normalized = NisargEngine.validatePayload('ledger.configure', submitted);
      var detail = snapshot.plotDetails.find(function(d) { return d.plotNo === plotNo; });
      if (!detail) backendError_('IMPORT_SCHEMA', 'A special ledger refers to an unknown plot.');
      detail[key] = normalized[key];
      detail.updatedAt = now; detail.updatedBy = actor;
      configured[key] = true;
      configuredCount++;
    });
    if (configuredCount !== 3) backendError_('IMPORT_REVIEW', 'Exactly three private special ledger configurations are required.');

    var sharedNote = 'Latest Excel 2026-11-30: dates in this shared buyer schedule are not attributed to individual plots. Existing plot summary/opening balances remain authoritative; edit allocations when evidence is available.';
    [16,18,20,23,24,29].forEach(function(number) {
      var row = snapshot.plots.find(function(p) { return p[0] === number; });
      if (row && row[19].indexOf(sharedNote) < 0) row[19] = [row[19], sharedNote].filter(Boolean).join('\\n');
    });
    NisargEngine.validateSnapshot(snapshot);
    var mismatch = NisargEngine.discrepancies(snapshot);
    if (mismatch.length) backendError_('IMPORT_REVIEW', 'Receipts would change recorded totals for plots: ' + mismatch.join(', '));
    // The batch contains BOTH opening-balance changes and itemized receipts,
    // together with a durable receipt and audit fragments. No direct writes.
    var result = commit_(config, loaded, snapshot, {
      id: 'import-historical-20261130', hash: inputHash,
      operation: 'historical.excel.import', actor: actor, now: now,
      reason: 'Historical itemization from latest user Excel; primary totals unchanged'
    });
    return { ok: true, count: importCount, payouts: payoutCount, undatedRetained: otherCount,
      flaggedUnposted: reviewCount, revision: result.revision };
  });
}

/**
 * Owner-run, additive metadata scan of the pre-existing private drawings/deeds.
 * The verified matching pattern is "Plot N.png" (maps), or a deed title
 * containing "Plot N" and "deed" / "agreement". Ambiguous files are skipped.
 * Set REFERENCE_FOLDER_ID in Script Properties; do NOT public-share files.
 */

/** Strictly parse plot numbers explicitly present in one deed filename.
 * Ambiguous buyer-only filenames require a private, owner-reviewed override. */
function nisargPlotNosFromDeedName_(name) {
  var normalized = String(name).replace(/_/g, ' ').replace(/\.pdf$/i, '');
  var matches = normalized.matchAll(/\bPlot(?:\s*No\.?)?\s*(\d{1,3})\b/gi);
  var numbers = [];
  for (var m of matches) {
    var n = Number(m[1]);
    if (n > 0 && numbers.indexOf(n) < 0) numbers.push(n);
  }
  // A jointly executed document can refer to two plots: "Plot 23 & 24".
  var andNumber = normalized.match(/\bPlot(?:\s*No\.?)?\s*\d{1,3}\s*(?:&|and)\s*(\d{1,3})\b/i);
  if (andNumber && numbers.indexOf(Number(andNumber[1])) < 0) numbers.push(Number(andNumber[1]));
  return numbers;
}

/** Owner-operated, additive import of existing diagrams and deed PDFs.
 * Only files immediately in these TWO whitelisted folders are inspected:
 *  - REFERENCE_FOLDER_ID: parent Villa Plots Layouts folder (images)
 *  - DEEDS_FOLDER_ID: direct-child DEEDS folder (PDFs)
 * The routine performs no broad Drive search or recursive traversal.
 */
function nisargIndexExistingPlotDocuments() {
  var properties = guardEditorEntry_(), config = config_(false, properties);
  var layoutsId = properties.REFERENCE_FOLDER_ID;
  var deedsId = properties.DEEDS_FOLDER_ID;
  var fileIdRule = /^[A-Za-z0-9_-]{10,200}$/;
  if (!fileIdRule.test(layoutsId || '') || !fileIdRule.test(deedsId || '') || layoutsId === deedsId) {
    backendError_('NOT_CONFIGURED', 'Set distinct REFERENCE_FOLDER_ID and DEEDS_FOLDER_ID to the verified private folders.');
  }
  if (!config.write) backendError_('WRITES_DISABLED', 'The workbook is not enabled for saving.');
  var overrides = {};
  if (properties.DEEDS_PLOT_OVERRIDES_JSON) {
    try { overrides = JSON.parse(properties.DEEDS_PLOT_OVERRIDES_JSON); }
    catch (_) { backendError_('INVALID_CONFIG', 'The private deed mapping is not valid JSON.'); }
    if (!overrides || Array.isArray(overrides) || typeof overrides !== 'object') {
      backendError_('INVALID_CONFIG', 'The deed mapping must be an object of file IDs to plot-number lists.');
    }
    Object.keys(overrides).forEach(function(fileId) {
      if (!fileIdRule.test(fileId) || !Array.isArray(overrides[fileId]) || !overrides[fileId].length ||
          overrides[fileId].some(function(n) { return !Number.isSafeInteger(n) || n < 1 || n > 999; })) {
        backendError_('INVALID_CONFIG', 'A private deed mapping is invalid.');
      }
    });
  }
  return withLock_(function() {
    var loaded = load_(config, false), snapshot = JSON.parse(JSON.stringify(loaded.snapshot));
    var layouts = DriveApp.getFolderById(layoutsId), deeds = DriveApp.getFolderById(deedsId);
    var parents = deeds.getParents(), nested = false;
    while (parents.hasNext()) if (parents.next().getId() === layoutsId) nested = true;
    if (!nested) backendError_('FOLDER_MISMATCH', 'The deeds folder must be a direct child of the designated layouts folder.');
    var candidates = [], skipped = 0;
    var imageFiles = layouts.getFiles();
    while (imageFiles.hasNext()) {
      var img = imageFiles.next(), match = /^Plot\s*#?\s*(\d{1,3})\.(png|jpg|jpeg|webp)$/i.exec(img.getName());
      if (!match || !/^image\/(png|jpeg|webp)$/.test(img.getMimeType())) continue;
      candidates.push({ kind: 'map', plotNo: Number(match[1]), file: img });
    }
    var deedFiles = deeds.getFiles();
    while (deedFiles.hasNext()) {
      var pdf = deedFiles.next();
      if (pdf.getMimeType() !== 'application/pdf' || !/\.pdf$/i.test(pdf.getName())) { skipped++; continue; }
      var explicit = nisargPlotNosFromDeedName_(pdf.getName());
      var override = overrides[pdf.getId()];
      if (override && explicit.length && (override.length !== explicit.length || explicit.some(function(n) { return override.indexOf(n) < 0; }))) {
        backendError_('FOLDER_MISMATCH', 'A private override conflicts with an explicit plot number in a deed filename.');
      }
      var plotNumbers = override || explicit;
      if (!plotNumbers.length) { skipped++; continue; }
      plotNumbers.forEach(function(plotNo) {
        candidates.push({ kind: 'document', plotNo: plotNo, file: pdf });
      });
    }
    var actor = internalOwner_(properties, false), now = new Date().toISOString();
    var added = 0, modifiedPlots = Object.create(null);
    candidates.forEach(function(candidate) {
      var file = candidate.file, plotNo = candidate.plotNo;
      var row = snapshot.plots.find(function(p) { return p[0] === plotNo; });
      if (!row || file.isTrashed()) { skipped++; return; }
      // Keep documents private. Do not change permissions as a side effect.
      var sharing = file.getSharingAccess();
      if (sharing === DriveApp.Access.ANYONE || sharing === DriveApp.Access.ANYONE_WITH_LINK) {
        backendError_('PUBLIC_FILE', 'A drawing or deed is publicly accessible; restrict its Drive sharing before indexing.');
      }
      var url = file.getUrl();
      var duplicate = snapshot.documents.some(function(d) {
        return d.plotNo === plotNo && d.kind === candidate.kind && !d.archived &&
          ((d.fileId && d.fileId === file.getId()) || d.url === url);
      });
      if (duplicate) return;
      if (candidate.kind === 'map' && snapshot.documents.some(function(d) {
        return d.plotNo === plotNo && d.kind === 'map' && !d.archived;
      })) {
        // Preserve an existing user-selected drawing.
        skipped++; return;
      }
      var managed = file.getSize() <= 2 * 1024 * 1024;
      var recordId = 'drive-' + file.getId().replace(/[^A-Za-z0-9_-]/g, '') + '-p' + plotNo;
      if (snapshot.documents.some(function(d) { return d.id === recordId; })) {
        backendError_('IMPORT_CONFLICT', 'A document association ID is already in use.');
      }
      snapshot.documents.push({
        id: recordId, plotNo: plotNo, kind: candidate.kind, name: file.getName(),
        fileId: managed ? file.getId() : '', mimeType: managed ? file.getMimeType() : '',
        url: url, archived: false, createdAt: now, updatedAt: now,
        updatedBy: actor, provenance: 'approved-layouts-and-deeds-folders'
      });
      modifiedPlots[plotNo] = true;
      added++;
    });
    Object.keys(modifiedPlots).forEach(function(key) {
      var plotNo = Number(key), row = snapshot.plots.find(function(p) { return p[0] === plotNo; });
      var refs = snapshot.documents.filter(function(d) {
        return d.plotNo === plotNo && !d.archived;
      }).map(function(d) {
        return { id: d.id, name: d.name, url: d.url, fileId: d.fileId,
          mimeType: d.mimeType, kind: d.kind };
      });
      row[15] = JSON.stringify(refs);
      if (row[15].length > 45000) backendError_('INVALID_REQUEST', 'Too many attachments for a plot.');
    });
    NisargEngine.validateSnapshot(snapshot);
    if (NisargEngine.discrepancies(snapshot).length) backendError_('IMPORT_REVIEW', 'Inconsistent receipts found: no document index was saved.');
    if (!added) return { ok: true, added: 0, skipped: skipped };
    var inputHash = digest_(stable_(candidates.map(function(item) {
      return [item.plotNo, item.kind, item.file.getId()];
    })));
    var state = commit_(config, loaded, snapshot, {
      id: 'drive-index-' + Utilities.getUuid(), hash: inputHash,
      operation: 'existing-drive.index', actor: actor, now: now,
      reason: 'Link only private plot images and deed PDFs from the two approved folders'
    });
    return { ok: true, added: added, skipped: skipped, revision: state.revision };
  });
}
