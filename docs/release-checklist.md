# v2 runtime verification and release checklist

This is a procedure and evidence checklist, **not a record of a completed deployment**. Leave a box unchecked until the exact runtime condition has been observed. Builds and mocked tests cannot verify Google authorization, actual sharing, deployed Apps Script versions, Vercel access gates or live persistence.

Keep verification evidence, deployment identifiers, private URLs, workbook/folder IDs, financial snapshots and credentials outside this public repository. Record the source commit and environment privately so results can be tied to the deployment actually tested. Do not copy production records into CI fixtures.

## Account and access gates

Verify these requirements for the account, project and workbook being released. They are not evidence that a release has succeeded.

| Gate | Required resolution |
| --- | --- |
| Google account sign-in | The authorized account must complete sign-in and the required Apps Script/Drive/Sheets authorization. A sign-in screen is not backend readiness. |
| Vercel project permissions | Confirm the account/team's permission to use an existing suitable project or create the intended project. |
| All-deployments protection | Apply the required setting through an authorized path, then verify it. Resolve any approval restriction with the account owner before continuing. |
| Source workbook sharing | Confirm there is no anonymous/general-link editing, only intended editors remain, and evidence of the restricted sharing state is retained. |

If one of these remains unresolved, production release remains blocked even if the code checks pass. Standard Vercel protection is insufficient when the production alias remains public. See the [developer guide](../README.md#vercel-access-and-release-gate).

## 1. Review source and offline checks

- [ ] Review the intended commit, dependency lockfile and configuration files. Confirm no real keys, endpoints, workbook/folder/project/team identifiers or business snapshots are committed or emitted in build logs.
- [ ] Use Node.js 24. From a clean checkout, run `npm ci`, `npm run check` and `npm run build`; all exit successfully.
- [ ] If the shared engine changed, run `npm run build:backend`, review/commit `apps-script/Engine.gs`, then rerun checks. The source-consistency test must pass without CI silently regenerating a stale artifact.
- [ ] Confirm the [CI workflow](../.github/workflows/check.yml) runs those same checks with no Google/Vercel secrets. Record its result for the intended commit; do not treat it as a deployment verification.
- [ ] Review the [production contract](production-contract.md) and [Apps Script setup](../apps-script/README.md). Confirm frontend/API and both Apps Script source files belong to the same reviewed release.

## 2. Prepare a separate test environment

- [ ] Back up the current workbook. Create a restricted test copy and a separate nonpublic upload folder. Use a separate Apps Script project/deployment and signing key for this environment.
- [ ] Confirm the test workbook's `Plot Master` A:T headers exactly match `NISARG_MASTER_HEADERS`. Check that plot numbers are unique positive integers and the stored numeric/text cells satisfy validation.
- [ ] Record private baseline evidence: master rows A:T, J/K receipts per plot, any P:T legacy material, unrelated tab names/content, existing file associations and sharing. Do not add this evidence to git.
- [ ] Identify populated P/S legacy cells before setup. Supported JSON must validate. Unsupported content must cause an explicit migration stop; do not clear the cells to make setup pass. Review an explicit migration if needed.
- [ ] Install `Code.gs`, generated `Engine.gs` and the manifest. Enable Sheets v4 and Drive v3. Set test Script Properties; confirm `APP_ENVIRONMENT=test`, the correct workbook/folder and a matching private signing key.
- [ ] Run `setupBackend()`. Verify all six app tables are created, existing master cells and unrelated tabs remain intact, and no preview/demo records appear.
- [ ] Run setup again. Verify opening balances and existing records do not change, no duplicate app rows are created, and an unchanged setup does not add another mutation receipt.
- [ ] Run `backendHealth()`. Expect `ok:true`, schema version 2, environment `test`, the expected plot count, and the intended write/upload capabilities. Inspect actual folder permissions separately; a configured folder ID alone does not prove privacy.
- [ ] Deploy the reviewed Apps Script version. Set matching Preview server variables. Confirm Preview cannot be pointed at a production-environment backend and production cannot use a test-environment backend.

## 3. Verify deployment access before loading business data

Test the preview deployment, generated deployment URLs, branch aliases and every intended production alias individually. Use a fresh signed-out/private session without bypass cookies, protection-bypass headers or share-link tokens.

- [ ] Vercel Authentication is enabled with **All Deployments** scope. No exception exposes the app or its API. Standard Protection is not accepted as proof of protected production domains.
- [ ] Anonymous `GET /`, `GET /api/state`, `GET /api/plots` and `GET /api/file?documentId=not-attached` reach the access gate rather than business JSON or file bytes. Inspect status, redirect target and body; a followed login-page HTTP 200 is not an application success.
- [ ] An anonymous same-origin-shaped `POST /api/mutate` also reaches the access gate. No business request is accepted merely because it uses the correct hostname and origin headers.
- [ ] An authorized project user can sign in and load the intended app. An account without project access cannot load its data. Verify user access with the account owner; this application does not implement its own per-user roles.
- [ ] `NISARG_API_ACCESS_MODE=vercel-protected` is set only after those checks. Verify that the custom-domain guard remains in place; custom domains are not a supported deployment route in this version.
- [ ] A direct Apps Script `GET` returns health metadata only. Unsigned, incorrectly signed and expired POST requests are rejected without returning business records or changing the workbook. Do not put the signing secret in browser tools to perform this check; use an authorized private server test.
- [ ] Review the transport regression results: signed `readState`, `mutate` and `readFile` requests with missing, malformed, wrong-workbook or wrong-environment targets are rejected before any Sheets or Drive access. A backend retargeted under the same test key must reject a request signed for its previous target. The application server supplies this target from its configuration, never browser input.
- [ ] The workbook and upload folder are restricted to intended users. Unauthenticated direct Sheet access cannot edit records. Disable legacy unauthenticated writer deployments so they cannot bypass v2 validation or audit.

If an account, permission, deployment policy or approval review prevents a required step, record that blocker and stop before production enablement. Do not bypass the access control to finish a test.

## 4. Verify live reads and source identity

- [ ] In the authorized test app, `GET /api/state` returns `ok:true`, `schemaVersion:2`, a revision, valid `loadedAt`, `source.sheetName='Plot Master'`, the configured workbook identity and `source.environment='test'`. Browser configuration does not expose the signing key or Apps Script endpoint.
- [ ] `capabilities.write` matches the backend write setting, `source.readOnly` is its inverse, and upload capability reflects the configured backend. A test-environment banner is visible.
- [ ] Compare all existing plots and primary receipt totals against the private baseline. Opening balances plus active primary itemization reconcile to J/K for each mode; the UI has not counted itemized payments twice.
- [ ] Historical openings are labelled undated. No fabricated booking/payment dates, default ownership status, extra plots or reconstructed payments have appeared.
- [ ] Legacy Q/R content is accessible in the plot's preserved-content section. Existing notes/documents and unrelated fields remain visible or explicitly flagged for migration.
- [ ] Repeated reads change `loadedAt` as appropriate but do not change the business revision, append operation receipts or write Sheet cells.
- [ ] A backend connection failure, sign-in HTML, source mismatch or malformed response produces a visible error. It must not display a successful empty portfolio or fall back to bundled records.

## 5. Verify writes using synthetic records in the test copy

Create clearly labelled disposable test records. Use test-only plot numbers and files; never perform destructive or synthetic accounting tests in the production workbook.

| Action | Required observation after acknowledgement and a fresh reload |
| --- | --- |
| Create a plot | A unique plot and detail record exist; opening receipts begin at zero. Reusing its number is rejected. Blank buyer fields do not delete it. |
| Edit plot and buyer | Metadata, dimensions, surroundings, contacts, dates, notes, negotiated value and cheque/cash allocation persist. Unrelated documents/transactions and other plots remain intact. |
| Invalid plot allocation | Expected cheque plus cash differing from negotiated value is rejected; no business row or success receipt is written. |
| Add primary payment | A dated, nonzero Cash/Cheque entry with paise persists once. The corresponding J/K aggregate changes by that signed amount; L:O and UI balances reconcile. |
| Correct payment | A reason is mandatory; the stable ID stays on its original plot/ledger. Aggregate change equals the difference between old and new active amounts. |
| Void payment | A reason is mandatory; the entry remains auditable with status `void`, is excluded from totals and appears only when the audit filter includes it. Reactivation through save is rejected. |
| Negative payment | A test reversal reduces the intended primary total without disappearing or changing its sign. |
| Correct opening receipts | A reason is mandatory. Only the opening total changes; existing dated entries retain IDs/dates/amounts. Negative openings remain valid. |
| Separate ledgers | Resale, primary payout and additional payout create/edit/void independently. Configuring titles, resale metadata and cross-project rows preserves ledger entries. Primary receipts do not change. |
| Cross-project total | A declared total row must agree with its component rows; invalid totals are rejected. |
| Enquiry | Create/edit a dated enquiry, use a blank or single positive plot number, track follow-up/status and archive/restore. Archived records cannot be edited before restoration. |
| Project cash flow | Exactly one nonnegative received/expended side is positive. Correction and void require reasons; invalid two-sided/zero entries are rejected. This ledger never changes buyer receipts. |
| Archive and restore plot | Archived record disappears from default lists, remains accessible through the archive toggle, retains balances/history/files and rejects ordinary edits. Restore permits editing again. |
| Literal Sheet text | A synthetic text value beginning with `=` is stored as literal text, not executed as a Sheet formula. CSV exports neutralize formula-leading text. |

- [ ] Inspect `App Operations` privately for representative saves. Each contains a durable receipt and complete audit parts from the same commit as its business update. Audit actor is the signed deployment/service; do not claim it identifies the individual human tester.
- [ ] Inspect the actual affected Sheet cells after reload. A toast, changed DOM, successful HTTP status without the expected acknowledgement, or an unrefreshed local state is insufficient evidence of persistence.

## 6. Verify retries, conflicts and recovery

- [ ] Capture one successful test `/api/mutate` JSON body privately. Resend **the identical** `requestId`, `revision`, `operation` and `payload` from the same authenticated origin. Expect `ok:true`, the same request ID and `replayed:true`; exactly one business entry exists and no second mutation is applied.
- [ ] For a transport upgrade, confirm the compatibility regression acknowledges a receipt created with the previous business hash. Preserve existing receipts and pending journals; install matching server/backend releases, then retry the original request. Its new signed target must not change its business hash or create a second payment. Mixed transport versions must fail closed.
- [ ] Resend that request ID with a changed payload. Expect `IDEMPOTENCY_CONFLICT` and no change. Do not simulate a retry by submitting a new form with a new request ID.
- [ ] Open two views of the same test record at the same revision. Save in one, then save the stale draft in the other. Expect `REVISION_CONFLICT`; the draft is retained, canonical data refreshes and explicit review is required before a new save.
- [ ] During a payment correction, void or remove that test entry through an independently reviewed test change and refresh the editing view. A missing or voided entry cannot be saved by choosing “keep my draft.” Confirm the existing entry is not recreated.
- [ ] Change receipt aggregates manually for two test plots, recording the intended corrections privately. Ordinary saves must return `RECONCILIATION_REQUIRED`. Correct each opening balance separately; the other discrepancy remains visible until repaired. No unrelated plot is overwritten.
- [ ] Exercise an archived plot requiring reconciliation: restoration remains possible; ordinary edits stay blocked until receipts reconcile.
- [ ] Simulate a lost/failed response only in the test environment. The UI must retain its draft and describe an uncertain outcome. An unchanged retry uses the same request identity and cannot apply a second payment. A different change is blocked until the pending outcome is resolved.
- [ ] Reload the same tab while a test request is unresolved. The recovery prompt remains. Choose **Recover pending save**: it first verifies the current workbook/environment, then sends the exact original request. An already committed request is acknowledged once; an uncommitted stale request is reported as rejected. No automatic replay occurs simply because the page loaded.
- [ ] Change the test configuration to a different workbook/environment while an unresolved test journal exists. Recovery refuses to send that request to the different source. Restore the original test configuration to recover it.
- [ ] Test unavailable/full session storage before a save. No POST is dispatched when the exact request cannot be retained and verified; the user receives a storage error. Include a near-limit file upload, because storing its base64 payload can exceed a browser's session-storage quota.
- [ ] After a confirmed save, a journal-cleanup failure does not turn the acknowledged operation into an apparent failed write. Recovery safely resolves the same receipt before another change. Never clear site data as the first response to an unknown outcome.
- [ ] If the tab/session was closed or site data cleared, verify the saved ledger before recreating an entry. The journal is not a general backup of unsaved form drafts or a queue shared across origins.
- [ ] Double-click a save button while a request is in flight. Only one request proceeds from the form. Refresh cannot replace canonical state with an older concurrent response.
- [ ] Set `WRITES_ENABLED=false` in test. Business reads still work, capabilities report writing disabled, and every mutation is rejected without changing cells or creating a file. Restore test writes after checking.
- [ ] Review the atomic-failure test results in `scripts/backend.test.mjs`. If a deployed failure is observed, verify the workbook and receipt together before retrying; do not manufacture production failures or clear receipts to rerun a request.

## 7. Verify private files and documents

- [ ] Upload one small valid PDF and one valid image to a test plot. Check signatures/MIME, the 2 MiB limit, preserved bytes and the private folder's actual sharing. No public permission is added.
- [ ] A map upload accepts PNG/JPEG/WebP and rejects PDF. Replacing a map archives the old association, retains both underlying files and displays the latest active drawing.
- [ ] Oversized, empty, invalid-base64, unsupported-MIME and signature-mismatched uploads are rejected before attachment. Verify that failed validation created no file.
- [ ] A private managed document downloads by its association ID; returned bytes match the upload. Response headers include private/no-store caching, `nosniff` and safe content disposition. Only images support `inline=1`.
- [ ] An arbitrary raw Drive file ID cannot be downloaded through this API. A missing or archived association fails; an external HTTPS link is not presented as a managed private file.
- [ ] Add a legitimate HTTPS external link and confirm it opens with its existing permissions. Invalid/non-HTTPS URLs are rejected.
- [ ] Unlink an attachment. Its association is archived, API access through that association is refused, and the Drive file remains intact.
- [ ] Verify the failed-association/retry behavior in the service harness: an unchanged upload retry reuses the marked file rather than creating a duplicate. Review any actual orphaned test files privately; do not delete production files automatically.

## 8. Review the interface and exports

- [ ] Test the main navigation, overview, plot directory, client schedules, reports, enquiries and cash flow on desktop and a narrow/mobile viewport. Check loading, empty, error, saving and retry states.
- [ ] Open every editor, make a change and cancel. Draft-discard prompts work; a failed save does not silently close the form or lose entered values. Missing historical dates remain blank when editing.
- [ ] Confirm active/archive and active/void filters have the stated behavior. Voided values never enter report totals, including exports and separate ledgers.
- [ ] Verify CSV output against the current selection and print preview for plot details, financial balances, itemized transactions, enquiries and cash flow. Primary openings remain undated and separate-ledger amounts remain separate.
- [ ] Check that UI labels describe one interested plot number, valid modes, required reasons and actual file limits. No old read-only-release banner or false “saved” confirmation remains when the backend is writable.

## 9. Production enablement

Do this section only after the test evidence and all access gates are accepted. Use read-only production checks first; synthetic accounting exercises belong in the test copy.

- [ ] Confirm approved production workbook/folder sharing, retire parallel legacy writers and take a fresh private backup of the full workbook and relevant file metadata.
- [ ] Install the reviewed backend into its production project with a distinct production key, `APP_ENVIRONMENT=production` and writes disabled. Record a compatible Apps Script version for rollback.
- [ ] Run additive production setup under the authorized account. Compare master A:T and unrelated tabs against the backup and verify the captured opening balances. Stop if migration validation fails.
- [ ] Deploy the reviewed frontend/API commit with Production-only connection settings. Confirm the production deployment returns the expected production source identity and remains protected on **every** alias.
- [ ] Repeat all unauthenticated access checks from section 3 against the actual production URLs. Check the Sheet/folder permissions independently of the app gate.
- [ ] Load production read-only and reconcile the displayed plots/primary totals against the approved private baseline. Verify private attachments that were already legitimately associated; do not create fake financial records.
- [ ] Resolve every remaining sign-in, permission, policy, approval and public-sharing blocker. Only then set the production `WRITES_ENABLED` property to exactly `true`.
- [ ] Reload and confirm writable capabilities. Verify the first authorized real operational change against its acknowledgement, Sheet row, fresh read and audit receipt. If no legitimate change is available, record production write verification as pending; do not fabricate a transaction to claim completion.
- [ ] Record the reviewed commit, hosting deployment, Apps Script version, environment, access evidence, baseline reconciliation, verified operations and any remaining limitation privately. Mark release complete only when the evidence supports that claim.

## 10. Rollback readiness

- [ ] Keep a compatible v2 frontend/API deployment, Apps Script version and pre-release workbook backup available to the authorized operator.
- [ ] Rehearse disabling writes and restoring compatible versions in test. Protection remains enabled throughout; rollback never reactivates a legacy unauthenticated overwrite endpoint.
- [ ] Distinguish code rollback from data correction. Restoring application code does not undo stored payments. A workbook restore requires consistent review of `Plot Master`, app tables, durable receipts and file associations.
- [ ] Before retrying a request with an uncertain outcome, inspect its receipt and business record. Before re-enabling writes after recovery, repeat environment/source checks, access checks and receipt reconciliation.
