# Nisarg Villas — Google Sheets migration

This branch brings the rebuilt React interface into the existing `adyy462/Nisarg-Villas` repository. It targets the existing Vercel project `nisarg-villas` and uses Vite (`npm run build`, output `dist`).

## Current scope

This is a **read-only integration release candidate**. It reads the existing plot web app through a same-origin Vercel function. It does not submit payments, replace Sheet rows, create files, or change sharing. Every write HTTP method returns 405 before contacting Google.

The app preserves recorded aggregate receipt totals. If itemized payment history is absent, it shows that history as unavailable instead of inventing receipt dates or transactions. Aggregate and itemized totals are not added together. A missing plot sale status is shown as not recorded, separately from payment settlement status.

Demo records and archived histories are not a substitute for live Sheet records. No business-data snapshot is bundled with the app or automatically inserted into a Sheet.

Enquiries and expenditure remain explicitly unavailable until their backend integrations are implemented. An unconfigured or inaccessible connection is not treated as a successful empty data load.

## Connection configuration

Configure the spreadsheet ID and Apps Script web-app endpoint through server-only environment variables. Keep actual deployment values, credentials, and data snapshots out of source control. `.env.example` contains placeholders only.

Before enabling a legacy endpoint that omits source metadata, independently verify that it reads the intended spreadsheet and expected columns. An endpoint owner can change its target, so an upgraded backend should return an explicit spreadsheet ID and schema version for server-side validation.

## Local checks

```sh
npm ci
npm run check
npm run build
```

For local live-read development, copy `.env.example` to the ignored `.env.local` file, supply `PLOTS_SPREADSHEET_ID` and the plot Apps Script `/exec` URL, and keep `NISARG_ALLOW_LOCAL_READS=true`. Then run `npm run dev`. No Google credentials or financial snapshots are included in this repository.

## Vercel preview configuration

Use the **existing** project and a non-production branch. Configure server-only values for its Preview environment:

| Setting | Value |
| --- | --- |
| `PLOTS_SPREADSHEET_ID` | The intended spreadsheet ID, supplied privately |
| `PLOTS_APPS_SCRIPT_URL` | The verified plot Apps Script `/exec` endpoint, supplied privately |
| `NISARG_API_ACCESS_MODE` | `vercel-protected` |

The API relies on the project's **Vercel Authentication** gate. Confirm that protection applies to the preview before enabling the connection. The API deliberately refuses custom domains. This branch does not provide a separate application sign-in system and must not be exposed by disabling deployment protection. Additional production access requirements need to be completed before release.

Store the connection settings in the hosting platform's server-side environment configuration, preferably scoped to the intended preview branch. Do not prefix these settings with `VITE_`; the browser calls `/api/plots` and does not need the Apps Script URL. No `no-cors` requests are used. API responses have `Cache-Control: private, no-store` and errors do not fall back to hard-coded business records. `NISARG_ALLOW_LOCAL_READS` is for local development only and is not needed on Vercel.

Publish changes through an authorized GitHub connection and verify the branch preview before promoting a production release.

## Required backend work before saving is enabled

Legacy whole-Sheet replacement can erase fields when the frontend and backend disagree about the column schema. Reconstructing aggregate receipts as dated transactions can also create an inaccurate history. The new interface avoids these write paths until a validated, targeted update contract is implemented.

The write upgrade must:

1. Open the configured spreadsheet explicitly by ID and require the exact tab and expected headers.
2. Authenticate the calling server and authorize the signed-in user before accessing financial records.
3. Accept targeted operations identified by stable plot and transaction IDs; preserve unrelated fields.
4. Validate complete requests before any Sheet mutation and reject stale revisions under an appropriate lock.
5. Preserve the distinction between aggregate receipts and itemized transaction coverage. Updating aggregate totals and then adding the full ledger again would double count receipts.
6. Return a readable acknowledgement after the intended write succeeds; retain unsaved edits on failure.
7. Avoid name/city cleanup filters, blanket clearing, implicit first-tab fallback, and automatic file-sharing changes.
8. Be tested against a copy of the Sheet before production writes are enabled.

Reconcile any archived history separately. Matching totals alone does not verify dates, notes or transaction IDs. The app does not automatically import archived history.

## Files

- `src/App.jsx`, `src/SecondaryViews.jsx`: interface and read states.
- `src/sheet-adapter.js`: validated legacy row conversion.
- `src/model.js`: financial calculations, with aggregate receipt support.
- `api/plots.js`, `server/plots.js`: read-only API and access/configuration guards.
- `scripts/check-data.mjs`, `scripts/api.test.mjs`: financial and API regression checks using anonymous fixtures.

The ChatGPT Site's `.openai/hosting.json` is deliberately absent. It belongs to the separate preview host and is not Vercel configuration.
