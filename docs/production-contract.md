# Production implementation contract

This file describes the implementation contract, not a claim that a deployment has passed verification. Keep all real Sheet IDs, endpoint URLs, folder IDs, keys and financial snapshots out of public source.

## Browser API

- `GET /api/state`: canonical state below, no cache.
- `POST /api/mutate`: `{requestId, revision, operation, payload}`. Exact acknowledgement `{ok:true, requestId, revision, state}` is required before showing success.
- `GET /api/file?documentId=...`: authorized private document download/preview.
- Same-origin JSON mutations only. The Vercel Authentication gate must protect **all** deployments/production aliases. No browser-supplied actor or backend target is accepted; both come from the application server's validated configuration.

Canonical state: `{ok:true, schemaVersion:2, revision, loadedAt, source:{spreadsheetId,sheetName:'Plot Master',environment:'test'|'production',readOnly:false}, capabilities:{write:true,upload:true}, plots, enquiries, expenditures, warnings}`.

`revision` is a deterministic fingerprint of all business-table contents, excluding request/audit receipts and read timestamps. Mutations compare it under the script lock. Any external edits observed before a write must cause a conflict/reconciliation error. A lock does not prevent a human editing Sheet cells concurrently.

## Plot model

Keep the current normalized plot shape: `id:'P'+plotNo`, positive integer `plotNo`, `areaSqM`, `areaSqFt`, `layoutNo`, `surveyNo`, `status`, `plotType`, `reservation`, `plotMapUrl`, `archived`, dimensions `{north,south,east,west}`, surroundings with `{type,detail}` for each direction, and `client:{name,city,phone,email,address,date,notes,documents}`. Existing plot numbers are stable; creation chooses a unique new number.

`financials` includes `ratePerSqFt,finalValue,expectedCheque,expectedCash,aggregateReceivedCheque,aggregateReceivedCash,openingReceivedCheque,openingReceivedCash,paymentHistory,historyStatus:'opening-plus-itemized'`. Receipts = undated opening balances + active new primary entries. Totals continue to use aggregate fields and must not add history again. Preserve negative opening receipts.

Payments: `{id,plotNo,ledger,date,mode,amount,reference,note,status:'active'|'void',createdAt,updatedAt}`. Ledger is `primary`, `resale`, `payoutPrimary`, or `payoutSecondary`. Modes are `Cash`/`Cheque`. Amounts may be signed (nonzero); use integer paise internally. Only active records contribute to totals. Corrections and voids require a reason. All dates are real YYYY-MM-DD dates; no default date for historical opening balances.

Separate metadata: `payoutSubLedger:{title,primaryEntries,secondaryEntries}`, `resaleData:{buyer,total,rate,summaryNote,jointAccountCheque,dmbCash,transactions}`, `avinyaCrossAccount:{note,rows:[{id,project,chqBal,cashBal,totalBal,isTotal}]}`. These never contribute to primary buyer receipts. Do not infer missing historical records.

## Operations and payloads

All payload schemas reject unknown keys and nonfinite numbers; text is length-limited. Sheet strings must be written as literal stringValue, preventing spreadsheet formula injection.

- `plot.create` / `plot.update`: `{plotNo,areaSqM,areaSqFt,layoutNo,surveyNo,status,plotType,reservation,dimensions,surroundings,client:{name,city,phone,email,address,date,notes},financials:{ratePerSqFt,finalValue,expectedCheque,expectedCash}}`. Creation begins with zero opening receipts. Updates preserve all unrelated fields and receipts. Require expected cash + cheque = negotiated value when saving financial fields. Client may be blank for unsold/reserved layout plots.
- `plot.archive`: `{plotNo,archived,reason}`; no physical deletion of financial records.
- `payment.save`: `{id,plotNo,ledger,date,mode,amount,reference,note,reason?}`. Upsert a stable ID; an existing ID cannot move to another plot/ledger or silently reactivate a void entry. Editing requires reason.
- `payment.void`: `{id,plotNo,reason}`.
- `opening.adjust`: `{plotNo,openingReceivedCheque,openingReceivedCash,reason}`. Explicit correction of undated historical receipt totals, with before/after audit.
- `ledger.configure`: `{plotNo,payoutSubLedger:{title},resaleData:{buyer,total,rate,summaryNote,jointAccountCheque,dmbCash},avinyaCrossAccount:{note,rows}}`.
- `enquiry.save`: `{id,date,name,phone,interestedPlot,requirements,status,followUpDate,notes}`. Status one of `New`, `Contacted`, `Site Visit`, `Negotiation`, `Booked`, `Closed`.
- `enquiry.archive`: `{id,archived,reason}`.
- `expenditure.save`: `{id,date,particulars,group,division,received,expended,reason?}`. Separate cash-flow ledger; nonnegative amounts, exactly one positive side. Editing requires reason. Groups: `Development & Infra`, `Acquisition & Land`, `Government Fees`, `Marketing`, `Administrative`, `Capital & Funding`, `Other`.
- `expenditure.void`: `{id,reason}`.
- `document.link`: `{id,plotNo,name,url,kind:'document'|'map'}`. HTTPS links; a new map replaces only its association, retaining old files.
- `document.unlink`: `{id,plotNo,reason}`. Archive the association, never delete the Drive file.
- `document.upload`: `{id,plotNo,name,mimeType,base64,kind:'document'|'map'}`. Maximum 2 MiB; PDF/PNG/JPEG/WebP with matching signatures. Private Drive file; never enable public sharing. Stable request ID/file description supports retry after file creation but before Sheet association.

Canonical enquiries additionally contain `archived,createdAt,updatedAt`; cash flow contains `status:'active'|'void',createdAt,updatedAt`. Documents contain `id,name,url,fileId,mimeType,kind,archived` and are associated with one plot.

## Apps Script transport and storage

Signed POST envelope: `{protocol:2,requestId,issuedAt,payload,signature}`. `payload` is base64url of UTF-8 JSON `{action:'readState'|'mutate'|'readFile',target:{spreadsheetId,environment:'test'|'production'},revision?,operation?,payload?,documentId?,actor:{type:'vercel-deployment',deployment:string}}`.

HMAC input is the exact string `2.requestId.issuedAt.payload`; SHA-256 signature is base64url without padding. Both sides use the same 32-byte key represented as a 64-character hex **string key** (UTF-8 string bytes, not hex-decoded). Reject signatures/timestamps older than 5 minutes before opening the spreadsheet. Read requests also require authentication. `doGet` is health-only.

Every signed action requires exactly the two target fields shown above, populated from the server's `PLOTS_SPREADSHEET_ID` and `NISARG_ENVIRONMENT`. After verifying the signature, Apps Script requires an exact match with its `SPREADSHEET_ID` and `APP_ENVIRONMENT` before any Sheets or Drive access, including receipt lookup. Missing, malformed or mismatched targets return `TARGET_MISMATCH`; there is no targetless compatibility fallback. Response source/environment validation remains required as a separate check.

Script Properties: `SPREADSHEET_ID`, `API_SECRET`, `UPLOAD_FOLDER_ID`, `APP_ENVIRONMENT` (`test`/`production`), `WRITES_ENABLED` (`true`). Vercel server variables: `PLOTS_APPS_SCRIPT_URL`, `PLOTS_SPREADSHEET_ID`, `PLOTS_API_SECRET`, `NISARG_ENVIRONMENT`, `NISARG_API_ACCESS_MODE=vercel-protected`. Real values are never source constants.

Keep Plot Master A:T intact. Add app-owned tables (prefer uniform ID/JSON records for flexible metadata; one row per transaction/record): `App Plot Details`, `App Transactions`, `App Enquiries`, `App Cash Flow`, `App Documents`, `App Operations`. Preserve all existing unrelated tabs and P:T raw cells until an explicit compatible operation changes them. Initial setup captures opening J/K once, minus any validated persisted initial itemized entries if present. Do not import preview seed data.

For each mutation, authenticate and validate the target; acquire ScriptLock; check durable requestId/hash receipt; compare revision; validate complete payload and aggregate reconciliation; construct targeted writes; commit business data, aggregate updates and durable operation/audit receipt in a **single** `Sheets.Spreadsheets.batchUpdate`. Repeated identical requests return success without duplicating the mutation; reuse with changed payload fails. No clear-and-replace sheet sync. Record generic service actor accurately; do not invent verified human identity.

The durable mutation hash remains SHA-256 of the stable, recursively key-sorted JSON `{action,revision,operation,payload}`. Target and actor are covered by the request HMAC but remain excluded from this existing business hash. A pending pre-upgrade request can therefore be signed with the required target and a fresh timestamp while retaining its original request ID, revision, operation and payload; an existing receipt is acknowledged without another mutation. Never clear receipts or pending journals to migrate transport versions. A target rejection occurs before receipt lookup and cannot claim that a previous save was not committed.

Drive creation cannot be atomic with Sheets: validate before creating; reuse the same upload file for a retry; atomically attach it and record the receipt afterward. Do not delete files on association failure. Downloads may only access file IDs attached to active document records.

## Frontend integration boundary

Root provides `useWorkspace()` returning `{state,loading,error,saving,refresh,mutate}`. `mutate(operation,payload)` retains a stable request ID/revision for exact retry after network errors, returns canonical state on acknowledged success, and throws readable errors otherwise. Forms retain entered values on failure; show save-in-progress and block duplicate submits. Conflict errors refresh state but never silently overwrite the user's draft.

Root owns the hook and server/API files. Plot UI owner owns App.jsx and a new PlotWorkspace.jsx/forms CSS file. Secondary UI owner owns SecondaryViews.jsx plus a new OperationsViews.jsx/operations CSS file. Shared.jsx changes only by root unless coordinated.

## Verification and release

Use a separate copied workbook and private upload folder for write tests. Verify plot updates, payments/corrections/voids, opening adjustments, other ledgers, enquiries, cash flow, private uploads, duplicate request replay, stale edits, validation failures, unauthenticated requests, reload persistence, and unchanged existing receipts. Then initialize production additively, deploy the same reviewed source, verify protected access, and replace the legacy unauthenticated endpoints. Keep a rollback version and a pre-migration workbook copy.
