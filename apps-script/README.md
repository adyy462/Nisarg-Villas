# Apps Script backend v2

For the internal edition without a separate host, also install generated
`Index.html` and follow [the internal Google app guide](../docs/internal-google-app.md).
Use an owner-only deployment and the additional `INTERNAL_APP_ENABLED` and
`INTERNAL_OWNER_EMAIL` properties; no browser signing key is needed.

Deploy Code.gs, generated Engine.gs, and appsscript.json together. The shared
rules live in backend/engine.js. Regenerate and test them with:

    node scripts/build-apps-script.mjs
    node --test scripts/backend.test.mjs

## Configuration

Set these values in Apps Script Project Settings → Script Properties:

| Property | Purpose |
| --- | --- |
| SPREADSHEET_ID | Explicit target workbook ID |
| API_SECRET | Random 32-byte key represented as a 64-character hexadecimal string |
| UPLOAD_FOLDER_ID | Private/nonpublic Drive folder for managed uploads |
| APP_ENVIRONMENT | test or production |
| WRITES_ENABLED | Exactly true to permit mutations |

Use the exact hexadecimal text as the UTF-8 HMAC key on both servers; do not
hex-decode it on one side. No real configuration belongs in these source files.

Enable the advanced Sheets v4 and Drive v3 services. The manifest declares both
services and spreadsheet/Drive OAuth scopes. Use a separate test workbook and
private folder before configuring the production workbook.

## Editor entry points

- setupBackend(): validate Plot Master A:T; add the six app-owned ID/JSON tables;
  capture existing aggregate opening receipts once; commit setup and its audit in
  one atomic Sheets API batch. Repeating setup preserves existing baselines.
- backendHealth(): read-only configuration/schema verification. Does not expose
  secrets or financial records.
- doGet(): health response only. No unauthenticated business reads.
- doPost(e): authenticated readState, mutate, or readFile.

App-owned tables are App Plot Details, App Transactions, App Enquiries,
App Cash Flow, App Documents, and App Operations. Existing unrelated tabs,
legacy payment totals, and original P:T cells remain intact at setup. Unsupported
existing document/itemized formats require an explicit migration; setup will not
guess, erase, or replace them.

## Request integrity and writes

See docs/production-contract.md for the signed envelope and payload schemas.
Every signed action includes a required `target:{spreadsheetId,environment}`
from the application server's configuration. HMAC validation and an exact match
against this backend's Script Properties happen before any Sheets or Drive
access, including receipt lookup. Missing, extra or mismatched target fields
fail closed with `TARGET_MISMATCH`. Keep response source checks enabled too.
Mutations compare the global
business-content revision under a ScriptLock. A single
Sheets.Spreadsheets.batchUpdate commits the targeted business changes, aggregate
receipt values, durable idempotency receipt, and chunked audit.

Request identity retains the existing stable JSON hash of action, operation,
payload and expected revision. It excludes the target and a changing server
deployment name so an exact retry after upgrading the signed transport can
return a pre-upgrade durable receipt. Target and actor remain part of the HMAC;
the actor is also audited. Reusing the ID for different business content is
rejected.

Deploy matching application-server and Apps Script releases. There is no
targetless fallback: mixed releases reject requests until both are upgraded.
Preserve pending save journals, request IDs and durable receipts during rollout.
Retry an unresolved request with its original revision, operation and payload;
the upgraded server adds the validated target and a fresh signed timestamp.
Never create a replacement payment merely because an upgrade interrupted its
acknowledgement.

The lock serializes this script's writers; it does not lock human Sheet editors.
Observed external changes invalidate revisions. Changes to receipt aggregates
outside the app also require explicit opening-balance reconciliation.

## Private files

Only PDF, PNG, JPEG, and WebP uploads up to 2 MiB are accepted, with matching file
signatures. Drive creation sets the request marker in the file description
atomically; a retry reuses that file if association failed. File creation and
Sheet association are different transaction boundaries. Files are never deleted
on association failure and no public-sharing permission is granted.

Unlinking or replacing a map archives its association without deleting files.
Only active managed document associations can be downloaded through readFile.
The response reports the configured environment and actual blob MIME/byte size.
The authenticated application server must validate source identity, file size,
base64 encoding and media signatures before serving content to the browser.

Do not retain the legacy unauthenticated overwrite endpoint as a parallel
production write path. Keep a workbook backup and prior deployment version for
rollback, and promote only after the copied-workbook tests pass.
