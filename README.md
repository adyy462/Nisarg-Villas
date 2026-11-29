# Nisarg Villas · property workspace v2

A React application for plot records, buyer receipts, resale and payout schedules, enquiries, project cash flow, and private attachments. Google Sheets stores the business records. The internal edition serves the complete interface from Google Apps Script and uses the signed-in Google owner account for access. It does not require Vercel or a separate hosting subscription. An optional Vercel HTTP adapter is retained for existing installations.

**This repository contains the editable v2 implementation. A successful build does not establish that a live deployment is configured, protected, or ready to accept production changes.** Follow the [internal Google app guide](docs/internal-google-app.md) for the owner-only edition. The [earlier hosting release checklist](docs/release-checklist.md) applies to the optional Vercel deployment.

## Internal app without a separate host

Run `npm run build:google` to generate `apps-script/Index.html`. Deploy it with the backend in the existing environment's Apps Script project, using **Execute as me** and **Only myself**. The same React interface then opens at that deployment's `/exec?app=1` URL. Internet access and the authorized Google account are required; this is not an offline application.

The internal build calls `google.script.run` directly. It contains no signing key and never falls back to a Vercel API when the Google bridge is unavailable. Every internal request checks that the active and effective Google identities both match the configured owner. Blank or mismatched identities are denied before accessing the workbook or files. Existing spreadsheet collaborators are not automatically given application access.

See [configuration, deployment, verification and daily use](docs/internal-google-app.md). Google Apps Script service quotas and Google Drive storage limits still apply.

## Implemented features

| Area | Available behavior |
| --- | --- |
| Overview and client schedules | Portfolio receipts and balances, cheque/cash reconciliation, recorded plot status, recent active receipts, buyer grouping and plot details. |
| Plot directory | Search and filters, card/table views, create a uniquely numbered plot, edit, archive and restore. Archived records remain accessible through the archive filter. |
| Plot and buyer records | Area, layout/survey references, status, plot type, reservation, dimensions, surrounding boundaries, buyer contacts, booking/registry date, address and notes. Unknown details can remain blank. |
| Primary payments | Add signed dated receipts or reversals, correct entries with a reason, void with a reason, and review voided history. Separately correct undated opening receipts with an audit reason. |
| Separate accounting | Resale buyer/allocation metadata and entries; primary/additional payout ledgers; cross-project reconciliation notes and rows. |
| Enquiries | Create/edit enquiries, record one interested plot number and broader requirements, track status and follow-up date, archive/restore, search, filter, export and print. |
| Project cash flow | Record a receipt or an expenditure, group/division reporting, corrections and voids with reasons, filters, CSV and print. |
| Documents and drawings | Attach HTTPS links, upload private files, replace a plot drawing, download managed attachments, and archive associations without deleting files. |
| Reports | Primary balances, payment-mode reconciliation, separately filtered transaction ledgers, date filters, optional voided history, CSV exports and printable reports. |
| Save behavior | Server acknowledgements, retained drafts after failure, duplicate-submit protection, explicit review after revision conflicts, and safe retry of an unchanged uncertain submission. |

The application uses saved Sheet data. It does not bundle a business snapshot, seed the workbook with preview records, or treat an inaccessible connection as a successfully loaded empty portfolio.

## Architecture

```mermaid
flowchart TD
  Browser["Private Google React interface"] -->|"Owner-checked RPC"| Script["Apps Script · validation and lock"]
  API["Optional protected Vercel API"] -->|"Signed server requests"| Script
  Script -->|"Atomic business and audit batch"| Sheets["Google Sheets"]
  Script -->|"Private uploads and downloads"| Drive["Google Drive"]
```

| Component | Responsibility |
| --- | --- |
| `src/App.jsx`, `src/PlotWorkspace.jsx` | Workspace shell, client schedules, plot editor, payments, separate ledgers and attachments. |
| `src/SecondaryViews.jsx`, `src/OperationsViews.jsx` | Overview, directory, reports, enquiries and project cash flow. |
| `src/useWorkspace.js`, `src/pending-journal.js` | Canonical state, explicit refresh, acknowledged saves, recoverable pending request identity and conflict handling. |
| `src/model.js` | Display calculations, dates, grouping and aggregate totals. |
| `server/workspace.js`, `api/` | Access/configuration checks, same-origin mutation validation, HMAC signing, backend/source validation and verified file responses. |
| `backend/engine.js` | Shared business validation, initialization, financial rules and targeted mutation planning. |
| `apps-script/Code.gs` | Script Properties, authentication, Sheet access, locking, atomic commit, durable receipts and private file handling. |
| `apps-script/Engine.gs` | Generated copy of the shared engine for the Apps Script runtime. Do not edit it directly. |
| `scripts/` | Anonymous financial fixtures, API tests, an Apps Script service harness and the engine generator. |

### Browser routes

- `GET /api/state` loads schema-v2 canonical state, including source identity, revision and capabilities.
- `POST /api/mutate` accepts `{ requestId, revision, operation, payload }`. Success must acknowledge that request ID and the returned state's revision.
- `GET /api/file?documentId=...` serves a verified file through its active attachment association. `inline=1` supports image previews.
- `GET /api/plots` is a compatibility alias for the canonical state reader. New interface code uses `/api/state`.

The browser never needs the Apps Script endpoint or signing key. API responses use private, no-store caching. See the [production contract](docs/production-contract.md) for payloads, canonical fields and the signed transport.

## Financial and storage rules

### Opening receipts and dated history

The existing `Plot Master` columns J/K contain aggregate cheque/cash receipts. Initial setup captures those totals as **undated opening receipts**, subtracting any explicitly supported, validated initial primary itemization already present. Setup does not assign dates to missing history.

After setup, for each payment mode:

```text
Recorded receipts = opening receipts + active primary payment amounts
Outstanding       = agreed allocation - recorded receipts
```

The UI uses the aggregate receipt fields. It must not add the itemized history to those aggregates again. Monetary validation and aggregation use integer paise; signed nonzero entries support reversals, and negative opening receipts remain valid. Voided entries stay available for audit and contribute zero to totals.

Changing a historical opening balance is a separate operation with a reason. If a direct Sheet edit changes J/K, the application warns about reconciliation and blocks ordinary saves. An authorized operator can correct affected opening balances one plot at a time after reviewing the evidence. Restoring an archived plot is allowed so its receipts can be reconciled. Never use opening corrections to invent a missing dated payment history.

Resale, both payout ledgers, cross-project balances and project cash flow remain separate from primary buyer receipts. Their amounts are not added to the buyer's sale balance. Plot status is recorded explicitly; payment settlement does not automatically declare a plot sold.

### Sheet layout and legacy material

The backend requires the exact `Plot Master` A:T headers declared in `apps-script/Code.gs`. It opens the configured workbook and named tab explicitly; it does not choose the first tab or clear and replace the sheet.

Setup additively creates these app-owned ID/JSON tables:

| Table | Stored records |
| --- | --- |
| `App Plot Details` | Opening receipts, archive state, plot/buyer metadata and separate-ledger configuration. |
| `App Transactions` | Stable primary, resale and payout entries, including voided entries. |
| `App Enquiries` | Enquiry records and archive state. |
| `App Cash Flow` | Project receipts/expenditures and void state. |
| `App Documents` | Attachment associations and managed-file metadata. |
| `App Operations` | Durable request receipts and chunked before/after audit records. |

Initialization preserves existing master rows, unrelated tabs, and raw P:T cells. P/S values in unsupported legacy formats stop setup with an explicit migration error. Supported JSON documents/itemized entries are validated before initialization. Original Q/R payout/resale text is retained separately and displayed for review; it is not silently interpreted as a new payment.

Old preview seeds, previously generated histories, other workbook tabs, separate expenditure endpoints and external archives are **not automatically imported**. An additional import requires verified source records, stable identities and an explicit reviewed migration. Matching a total does not establish the dates or notes behind it.

### Concurrency, retries and audit

Apps Script authenticates requests before opening the workbook. Under a script lock, it checks a durable request receipt, compares the expected business-content revision and validates the operation. A single Sheets API `batchUpdate` commits the affected records, applicable aggregate changes, receipt and audit parts. A stale request is rejected before its business changes are applied.

An exact repeat of an acknowledged request returns its receipt without applying it again. Reusing a request ID for different business content is rejected. After an unknown network outcome, use **Retry and confirm previous save** to resolve the original submission; creating another entry can defeat duplicate protection.

Before sending, the browser writes and verifies one pending request in this tab's session storage, including its original ID, revision, payload and workbook/environment identity. It survives a reload in the same tab and origin. Recovery is explicit: first verify the current source, then resend the exact stored request. A pending unknown outcome blocks a different change. Storage failure stops dispatch rather than sending an unrecoverable request. Receipt recovery remains available when ordinary backend writes are disabled.

A verified acknowledgement releases the pending request. A verified rejection during a normal form save releases it while leaving the draft in the form. If explicit recovery after a reload proves that the change was not committed, the submitted values remain available for review/download until the user dismisses that unsaved draft. The backend reports a definite noncommit only after checking durable receipts and before starting its Sheet batch; an exception after the batch remains an unknown outcome.

The journal stores only the pending submitted change, which can include attachment bytes; it stores no signing keys or full workspace snapshot. It is not a general backup of unsaved form drafts or a multi-operation offline queue. Closing the tab, clearing session data or moving to another origin can remove access to the journal. In those cases, verify the saved ledger before entering the same payment again. A browser storage quota can require a smaller attachment even when it meets the backend's maximum file size.

The script lock serializes this script's requests. It does **not** lock a person editing Sheet cells at the same moment. Limit direct workbook editing, and retire legacy unauthenticated writer deployments before production use.

Audit records identify the authenticated **Vercel service/deployment**, plus operation, reason and before/after records. They do not identify a verified individual app user. This implementation has no separate application login, per-user roles or human approval workflow; people admitted through the deployment's access gate share the capabilities enabled for that backend.

### Private files

Managed uploads accept PDF, PNG, JPEG or WebP, at most 2 MiB, with matching file signatures. Plot drawing uploads must be images. The upload folder must be private to intended users; the app never grants public file sharing. Existing HTTPS links retain their own permissions.

Drive file creation and the Sheet commit are separate transactions. A request marker allows an unchanged retry to reuse a previously created file when association failed. Unlinked/replaced attachments and failed-association files are retained; the application does not silently delete them. Downloads require an active association, and the Vercel API validates source identity, MIME, byte length, canonical base64 and media signature before serving content.

## Development

Use Node.js 24 and the committed `package-lock.json`. The automated checks use synthetic data and mocked services; they need no production keys or workbook access.

```sh
npm ci
npm run check
npm run build
```

The Vite build output is `dist`. If `backend/engine.js` changes, regenerate the Apps Script artifact before checking and committing:

```sh
npm run build:backend
npm run check
npm run build
```

Commit `apps-script/Engine.gs` with its source change. The backend test checks that the generated artifact matches the engine. The [GitHub Actions workflow](.github/workflows/check.yml) runs install, checks and build on pull requests and pushes. It neither deploys Apps Script nor proves the protection of an external hosting project. Configure the check as a required branch rule if it must block merges.

For local development, copy `.env.example` to ignored `.env.local`, configure only a separate test backend, and run:

```sh
npm run dev
```

Open the localhost URL printed by Vite. Local API access requires `NISARG_ALLOW_LOCAL_READS=true` and `NISARG_ENVIRONMENT=test`. Despite the legacy variable name, it enables the local workspace API; writes are possible when that test backend enables them. Do not use a production workbook for local write testing or expose the development server as a public service. A missing connection produces an explicit error, not a demo-data fallback.

## Configuration and deployment

Keep real workbook/folder IDs, deployment endpoints, signing keys and financial evidence in private configuration. Do not commit them, place them in frontend code, or prefix server settings with `VITE_`.

### Separate environments

Use separate Apps Script projects/deployments, workbook copies, upload folders and signing keys for test and production. Every Preview deployment must target the test environment. A Production deployment must target production. The server rejects mismatched backend source/environment metadata.

| Server environment variable | Local / Vercel Preview | Vercel Production |
| --- | --- | --- |
| `PLOTS_SPREADSHEET_ID` | Private ID of the test workbook. | Private ID of the approved production workbook. |
| `PLOTS_APPS_SCRIPT_URL` | Test Apps Script web-app `/exec` endpoint. | Production Apps Script web-app `/exec` endpoint. |
| `PLOTS_API_SECRET` | Test signing key; identical to the test Script Property. | Distinct production signing key; identical to its Script Property. |
| `NISARG_ENVIRONMENT` | `test` | `production` |
| `NISARG_API_ACCESS_MODE` | On Vercel: `vercel-protected`, only after access verification. | `vercel-protected`, only after access verification. |
| `NISARG_ALLOW_LOCAL_READS` | `true` for localhost development only; not needed on Vercel. | Do not enable; it cannot authorize production access. |

Vercel supplies its own `VERCEL`, `VERCEL_ENV` and `VERCEL_URL` runtime values. Do not spoof those values to bypass environment checks.

| Apps Script Property | Test | Production |
| --- | --- | --- |
| `SPREADSHEET_ID` | Test workbook. | Approved production workbook. |
| `API_SECRET` | Same test key as `PLOTS_API_SECRET`. | Same production key as `PLOTS_API_SECRET`. |
| `UPLOAD_FOLDER_ID` | Separate nonpublic test folder. | Approved nonpublic production folder. |
| `APP_ENVIRONMENT` | `test` | `production` |
| `WRITES_ENABLED` | `true` for copied-workbook verification. | Start disabled; set exactly `true` only at the release gate. |

Generate a cryptographically random 32-byte key, represented by 64 hexadecimal characters, using your private secret-management process. Both runtimes use that exact hexadecimal text as the UTF-8 HMAC key; do not hex-decode it on one side. Do not put generated keys in terminal transcripts, issue comments or deployment reports.

### Apps Script setup

Follow the [Apps Script setup guide](apps-script/README.md) and the [request/storage contract](docs/production-contract.md).

1. Back up the intended workbook and verify sharing. Anonymous or general-link writer access is a production blocker. Keep only approved editors; use a separate restricted copy for testing.
2. Sign into the Google account authorized to deploy the backend and access its workbook and upload folder. Install `Code.gs`, generated `Engine.gs` and `appsscript.json` together.
3. Enable the advanced Sheets v4 and Drive v3 services declared in the manifest and set the environment's Script Properties.
4. Run `setupBackend()` manually after reviewing the selected environment. This is an additive write and captures opening balances. Run it a second time to confirm that the existing baselines remain unchanged. Then run read-only `backendHealth()`.
5. Deploy the web app under the authorized deploying account so the application server can send signed POST requests without an interactive Google sign-in page. A publicly reachable transport endpoint is acceptable only because business reads and writes require HMAC authentication; it does not require making the Sheet or Drive folder public.
6. Set the matching server variables in the intended hosting environment. Changing Apps Script source requires deploying a new web-app version; saving the editor alone does not update the deployed `/exec` version.

### Vercel access and release gate

Configure the project for Vite, build command `npm run build`, output `dist`, and Node.js 24. `vercel.json` configures the API duration and response security headers. Link the intended repository and production branch; keep test connection values in Preview and production values in Production. Environment changes require a new deployment to take effect.

**Vercel Authentication must protect All Deployments, including the primary production alias, branch aliases and generated deployment URLs. Standard Protection excludes production domains and does not satisfy this application's requirement.** Verify every intended URL and its API routes from a fresh unauthenticated session. See [Vercel's protection scope documentation](https://vercel.com/docs/deployment-protection) and its [All Deployments update](https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan).

`NISARG_API_ACCESS_MODE=vercel-protected` is a configuration assertion, not an application login or automatic proof that the external gate is working. The current API accepts Vercel's `.vercel.app` hosts and rejects custom domains. Do not disable protection or relax that guard to make a deployment appear connected.

If the account cannot create/configure the intended hosting project, the authentication scope cannot be applied, an approval review blocks the change, or Google authorization is incomplete, keep production writes disabled and resolve that access gate through the account owner. A public-writer Sheet must also be restricted before enabling the app. Do not label a release production-ready while any of these conditions remains unresolved.

Promote only the same reviewed source that passed the copied-workbook checks. After deploying, repeat the production access/source checks in the [release checklist](docs/release-checklist.md). A Git push, green build, successful mock test or visible interface is not a substitute for live verification.

## Recovery and rollback

1. Pause new saves by setting `WRITES_ENABLED=false` in the affected backend. Keep deployment protection enabled. Read the operation receipts before retrying an uncertain save.
2. Preserve a private incident snapshot and record the current source commit, Apps Script version and hosting deployment. Review whether the issue concerns code, configuration or stored data.
3. For a code rollback, restore a known compatible v2 frontend/API deployment and Apps Script version as a pair. Recheck their environment, workbook and signature configuration. Never restore a legacy unauthenticated whole-sheet writer as the recovery path.
4. A code rollback does not undo financial writes. Prefer explicit audited corrections when records are valid. If a workbook restore is necessary, stop writers and restore/reconcile the master, app-owned tables and operation receipts consistently; restoring only aggregate cells can conflict with retained transactions. Preserve private Drive associations and files for review.
5. Repeat source, access, reconciliation and acknowledgement checks before re-enabling writes. Retain the pre-release workbook backup and compatible deployment versions until the release has been accepted.
