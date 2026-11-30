# Internal Google app

This edition uses the existing Google Apps Script project to serve the React interface, read the Sheet, and save audited changes. There is no separate Vercel subscription or application server to operate. It requires an internet connection and the authorized Google owner account. Apps Script quotas and Drive storage limits apply.

## Access model

Create a **separate versioned deployment in the existing environment's Apps Script project** with:

| Deployment setting | Required value |
| --- | --- |
| Type | Web app |
| Execute as | Me, the configured Google owner |
| Who has access | Only myself |
| Opening URL | That deployment's `/exec?app=1` URL |

Do not use a new script project to write concurrently to the same workbook: script locks belong to a project. Keeping the UI and backend in the existing project preserves the lock shared by all its v2 writers.

Google's owner-only deployment gate is supplemented by server checks on every internal request. Both `Session.getActiveUser().getEmail()` and `Session.getEffectiveUser().getEmail()` must be nonempty and exactly match `INTERNAL_OWNER_EMAIL` after case normalization. The effective user alone is never accepted as caller identity. An unavailable identity fails closed. A verified signed-in owner must pass this check in the real deployment before release.

The application is initially for that owner. Existing Sheet editors keep their Sheet access but do not automatically receive app access. Multiuser access needs an explicitly reviewed identity and file-permission design; changing the deployment to Anyone is not sufficient.

## Source and configuration

From the repository:

```sh
npm ci
npm run check
npm run build:backend
npm run build:google
```

Install these four files together in the environment's existing Apps Script project:

- `apps-script/Code.gs`
- `apps-script/Engine.gs`
- `apps-script/Index.html` (generated; do not manually edit its minified code)
- `apps-script/appsscript.json`

The manifest retains the existing Sheets and Drive services and adds the `userinfo.email` scope used to check the signed-in owner. The owner may need to authorize this updated scope. Never put an API key, a Sheet snapshot, or private identifiers into the HTML bundle or public repository.

Keep the existing `SPREADSHEET_ID`, `APP_ENVIRONMENT`, `UPLOAD_FOLDER_ID`, `API_SECRET`, and `WRITES_ENABLED` properties. Add:

| Script Property | Value |
| --- | --- |
| `INTERNAL_APP_ENABLED` | Exactly `true` |
| `INTERNAL_OWNER_EMAIL` | The Google account that owns and deploys this backend |

Use the test project's test workbook and private folder first. Production continues to use its original workbook, tables and folder. **Do not run setup again merely to change the interface.** Existing opening balances and receipts remain authoritative.

Saving the editor does not update a versioned deployment. Deploy the reviewed version with the owner-only access settings, then verify the actual URL while signed in as that owner. The default `/exec` route remains a metadata-only health response; append `?app=1` to open the interface.

## Save and file behavior

The internal build uses one guarded `google.script.run` entry point. It passes no signing key. Mutation and file requests include the workbook/environment from the loaded state, and the server rejects a different target. Audit records use the verified Google identity; the client cannot select its actor.

Both internal RPC and the optional signed HTTP path use the same lock, validation, stable business hash, atomic Sheet batch, durable request receipt and fresh-read acknowledgement. A timeout does not cancel an Apps Script save. The browser therefore keeps the original request ID and exact payload for recovery, ignores late callbacks after a timed-out call, and does not silently create a replacement transaction.

Managed files are read by active association ID and returned only after authorization. The internal interface validates their metadata, size and content signature before creating a browser Blob URL. Image previews and document downloads use these private bytes; they do not depend on `/api/file` or public Drive links. The 2 MiB upload/download limit remains. Unlinking archives an association and retains the underlying file.

The browser needs session storage for safe pending-save recovery. If storage is unavailable in the Google frame, saving is blocked with an explanation rather than continuing without a journal. Refreshing the same tab preserves that pending request. Avoid clearing browser storage or opening a replacement save while a request remains unconfirmed.

## Verification before using production

Use the copied test workbook for synthetic changes, then inspect the persisted records and operation receipts. Verify:

1. The owner-only deployment loads the correct test environment and expected source records.
2. Unauthenticated access does not return the interface or business data. The server also rejects blank, other-user and execution-mode-mismatched identities before any Sheet/Drive call.
3. A synthetic enquiry saves through the actual Google-hosted interface, survives a full reload, and can be archived. Its exact durable receipts and audit fragments match the intended changes.
4. A small private image/PDF uploads and opens through RPC; the file retains restricted Drive sharing. Archive synthetic associations after checking them.
5. Save recovery and revision conflicts retain their existing behavior. Unit/service tests cover abort handling, source mismatch, replay and uncertain outcomes; do not create unnecessary production transactions to demonstrate these cases.
6. The production deployment uses the same reviewed code, original workbook and private folder. Existing records, opening balances and original formulas remain unchanged by this interface migration.
7. The production interface reports the production source and expected capabilities. The first legitimate business change should be checked against its receipt, a fresh Sheet read and audit entry.

Record deployed versions, private URLs and verification evidence outside the public repository. Once the internal application is verified, the earlier Vercel app can be paused and unused signed HTTP deployments retired without changing stored business data.

## Daily use

Bookmark the verified internal app URL. Sign in with the configured owner account, open the app, and use its existing navigation and forms. The app writes to the same Sheet and keeps the same history. There is no local Node.js installation or development server required for daily use.

Google documentation: [Web app identity and access settings](https://developers.google.com/apps-script/manifest/web-app-api-executable), [Session identity](https://developers.google.com/apps-script/reference/base/session), [HTML-service RPC](https://developers.google.com/apps-script/guides/html/communication), and [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).


## Historical Excel import (30 November 2026)

The latest uploaded `NISARG VILLAS PLOT DETAILS.xlsx` contains 129 dated single-plot receipts safe to attribute, 3 undated references (Truck Firefight, CAPITAL GAIN, advance), and a fourth extra Plot 11 cash entry of ₹5,00,000 (22 May 2026) **explicitly excluded by the owner for now**. The two shared buyer blocks must not be assigned to individual plots without proof; private resale and cross-account reference configurations are stored only in the review workbook, not public source. The original historical opening balances continue to represent those shared transactions.

A separate review workbook `Nisarg_Villas_Historical_Import_Review.xlsx` contains an `Import Staging` tab with the source row of every receipt, a formula-based `Plot Reconciliation`, a `Plot 11 Review`, a `Shared Buyer Review`, and a `Plot 11 Payouts` schedule. Always retain the original Excel and a timestamped backup of the live Sheet.

The owner-only migration helper is `apps-script/HistoricalImport.gs`. **The helper is not part of a live deployment until copied to the existing production Apps Script project; a GitHub commit alone does not change Google Apps Script.**

1. First import the review workbook into a separate, private Google Sheet for checking. Copy its `Import Staging` (A:J, 133 receipt rows), `Plot 11 Payouts` (A:G, 12 payout rows), and `Special Ledgers` (A:D, exactly three private ledger configurations) tabs into the correct live workbook. Keep all headers and rows exactly, and review the private special-ledger payloads before proceeding.
2. Inspect individual unusual amounts, total and date columns, the single explicitly unposted Plot 11 row, and the three undated adjustments. Check that `App Transactions` contains no newer historical records; otherwise stop and revise the import.
3. Add `HistoricalImport.gs` from the reviewed GitHub version to **the same Apps Script project** that owns the existing backend, retaining the script lock, validated `NisargEngine`, and audit trail.
4. In the editor's Script Properties, set `HISTORICAL_IMPORT_APPROVED=true` temporarily. Run `nisargImportHistoricalReceiptsFromStaging` as the authorized owner. **Do not run the helper a second time with changed data.** The helper checks the exact transaction count and unique IDs, applies itemized receipts and reducing opening balances together in one atomic, audited Sheets API batch, then verifies the durable receipt.
5. Remove the temporary approval property and, after verified import, archive the staging tab outside the operational workbook. Compare current Plot Master summary amounts and all 22 plot balances with the snapshot from before import, and inspect dated payments in the app after a fresh reload.
6. Keep the Plot 11 review note visible; the extra ₹5 lakh remains unposted. When the accounting treatment is resolved, use normal audited payment and correction actions. Do not quietly increase the current primary totals.

## Original Google Drive plot drawings and deeds

The user-designated allowed Drive folders have been verified:

- `REFERENCE_FOLDER_ID`: `1j---eVWj3O5c4a-FirCiSrXtWFBrpqRZ` — **Villa Plots Layouts**. Individual plot drawings are direct files in this folder.
- `DEEDS_FOLDER_ID`: `1nAkJkG-EEGAiVr6gAA_GPZ0PcGL5ZqLI` — **DEEDS**, verified as a direct child of Villa Plots Layouts. Five sale-deed PDFs are direct children of this folder.

The approved indexer `nisargIndexExistingPlotDocuments` scans **only** direct image files in the first folder and direct PDFs in the second folder. It checks the exact folder-parent relationship before saving. It does not recursively scan Drive, search all files, expose outside files, or change sharing permissions. A public-file sharing configuration halts indexing.

Verified deed associations from actual filenames:

- `Plot_No_22_Sale_Deed_DRAFT FINAL.pdf` -> Plot **22**.
- `Sale Deed - Plot No 23 & 24.pdf` -> **both** Plots **23 and 24**; one private file may have two plot associations.
- `Plot no 15 - Anupama Manvendra Vairat.pdf` -> Plot **15**.
- `Plot No 18.pdf` -> Plot **18**.
- `Dr. Pradyumna Vairat sale deed docs.pdf` -> **confirmed by the owner as Plot 8**: the filename has no plot number, so enter a private `DEEDS_PLOT_OVERRIDES_JSON` Script Property that maps this file ID to `[8]` before indexing. Do not hard-code the buyer name, file ID, or private association in public source. The Plot Master shows Dr Pradyumna Vairat in Plot 8, but do not infer a legal document association from a person-name match without approval. Once verified, configure `DEEDS_PLOT_OVERRIDES_JSON` in private Script Properties as a file-ID-to-plot-array mapping.

**Important:** These folder limits are explicitly enforced for the indexing helper; they do **not** themselves narrow OAuth scopes. Before deploying to other users, also review all existing document-upload and file-read functions in the current live Apps Script. Enforce server-side folder allowlisting for all document access, move the configured upload destination inside the designated folder, and confirm the existing app cannot open documents outside those paths. Do not replace live `Code.gs` without comparing its latest editor version to the proposed source.

The app's managed-file reader currently supports files up to 2 MiB. Larger legal deed PDFs must be opened by a Drive link with appropriate Google permissions, not inlined in the app until a separate safe large-file preview is implemented. Do not set the deeds folder to "Anyone with the link". Keep original files in Drive; store only references in `App Documents`.

## Additional password gate and staff access

The GitHub source implements a password gate before loading any business data. It adds `nisargInternalUnlock`, server-verified memory-only access tokens (30 minute inactivity limit), rate limiting, and the `Lock app` UI. A user must still be individually allowed by Google identity. The password is intentionally **not in GitHub source**, in generated `Index.html`, or in a browser URL.

To provision the password securely as the original owner:

1. In the existing **owner's** Apps Script project, set temporary Script Property `APP_INITIAL_PASSWORD` to the owner's chosen password, without putting it in source code or chat.
2. Run `nisargProvisionAppPassword()` in the editor as the configured owner. This writes a salted password verifier in `APP_PASSWORD_SALT` and `APP_PASSWORD_HASH` and deletes `APP_INITIAL_PASSWORD`.
3. Inspect Script Properties to confirm only the salt and hash remain. Rebuild the new UI using `npm run build:google` and update **Code.gs, Engine.gs, HistoricalImport.gs and generated Index.html** together in the existing project. Deploy a new version to the existing web-app deployment and verify the same /exec?app=1 link.
4. Verify that opening the app presents the lock screen; an unauthenticated RPC cannot read state, save, or download a document. After unlocking, retry a test enquiry and confirm a saved receipt. Check wrong passwords trigger rate limits.
5. For staff access, list approved individual Google addresses in `INTERNAL_ALLOWED_EMAILS` (comma-separated, no public visitors), share the Sheet as Editor only with users who need to edit underlying data, and grant the correct Drive-folder access for private deeds. Change the versioned Google web-app deployment to **Execute as user accessing the web app**; require Google sign-in and successful OAuth permission. The app fails closed if Google does not reveal the verified account identity. Do not widen the deployment until these checks pass.
6. **Warning:** Staff with Google Sheet editor access can edit the Sheet directly, regardless of the additional app password. For stricter access controls, create a separately permissioned backend operated by the owner with a reliable per-user identity mechanism, or grant staff only restricted roles.

No subscription or Vercel Pro is required for the Google-hosted internal app. As with every Apps Script deployment, the actual production link remains on the previously deployed version until its owner deploys the built and reviewed updates.
