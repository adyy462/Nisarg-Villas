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
