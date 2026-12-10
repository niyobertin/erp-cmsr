# CMSR-54 Proforma quotations

Step 39 · RRA #12, #43 · Test T17. Depends on step 33 (sale service), step 35 (A4 PDF) and step 27 (PS layout); all are on `main`.

## What was built

**API (`api/src/modules/sales/proforma.*`)**
- `ProformaMeta { invoiceId, companyId, branchId, validUntil, status OPEN|CONVERTED|EXPIRED, convertedInvoiceId? }` on top of `SalesInvoice` with `salesType PROFORMA` (label PS). Migration `20261203011929_proforma_meta`.
- `POST /proformas` (`sales.create`, `branchScope`, `requireInitializedDevice`, `requireVsdcAvailable`, `idempotency`, `audit`): prices the cart like a sale. It runs no stock check and collects no payment. It signs with `saveSales` `salesTyCd P` / `rcptTyCd S`, then stores the signature under label PS and appends to the journal. It posts no stock, receivables or accounting. A validity date in the past is refused (422 `PROFORMA_VALIDITY_PAST`).
- `GET /proformas?status=&q=`, `GET /proformas/:id`, `GET /proformas/:id/pdf` (A4), `POST /proformas/:id/email { to }` (nodemailer, SMTP from env).
- `POST /proformas/:id/convert?confirmPriceChanges=` (`sales.create`): re-prices the proforma lines at current prices.
  - When any line differs, it answers 409 `PROFORMA_PRICE_CHANGES` with the diff, and the caller retries with `confirmPriceChanges=true`.
  - Conversion goes through the NS service with its own invoice number and NS counter, plus stock, payments and the journal.
  - Tx A locks the `ProformaMeta` row `FOR UPDATE`, re-checks status and expiry, and re-checks prices against the confirmed ones (409 `PROFORMA_PRICE_CHANGED` if they moved in between).
  - If the VSDC refuses or is unreachable, the NS is marked FAILED and the proforma goes back to OPEN.
- Expiry: `expireOpenProformas()` (audited) moves OPEN proformas past their Kigali validity date to EXPIRED. It runs before every conversion and from `pnpm --filter @cmsr/api worker:proforma-expiry`, which runs at start-up and after each Kigali midnight.

**Back office**: *Sales › Proformas*
- List with status and search filters, and a create form (customer, lines, validity).
- Detail panel with Download PDF, Email, and Convert to sale with a price-change dialog and payment step.
- New `Skeleton` component for loading states.

## Acceptance criteria (T17)

- [x] **PS has the PROFORMA title, no signature lines and the not-official text.** Tests check both the roll receipt text and the A4 invoice HTML: `PROFORMA`, `THIS IS NOT AN OFFICIAL RECEIPT`, no `Signature:` / `Receipt Signature`. The signature row is stored with label PS.
- [x] **Conversion creates a fresh NS.** Test: the converted invoice is a separate NS with a higher `invcNo`, `saveSales` `salesTyCd N`, one stock movement and one payment. The proforma is CONVERTED and links to it.

Also covered: the exact PS `saveSales` JSON; no stock movement or payment on a PS; the price-change confirmation; a VSDC refusal reopening the proforma; a second conversion refused; expiry blocking conversion; the emailed PDF; company isolation.

## Migrations

- `20261203011929_proforma_meta`

## New env variables

None. Email uses the existing `SMTP_*` settings.

## Base

This PR builds on `chore/remove-build-artifacts`: the stale compiled `navigation.js` and `i18n/en.js` on main would otherwise shadow this PR's TypeScript changes. Merge that PR first.

## Verification

Run on 10 Dec 2026 against the mock VSDC with an isolated test database:
- API: 59 files, 483 tests passed (including training and proforma together)
- Back office: 10 files, 39 tests passed; lint and typecheck clean

## Provenance

This work was recovered from an earlier agent session's checkpoint (`2f82557`). The local branch had no commits, and the working copy in the main checkout held only empty `.js` stubs. Only the proforma files were taken from that checkpoint. Its unrelated UI polish of about 30 pages is kept on branch `wip/agent-78bbe0d2-ui-polish-proforma` for a separate review.

## Left out

- Showing PS in X/Z totals separately: step 55 (CMSR-76).
- Running the expiry worker under the shared worker process: the worker app is missing from the repository (see CMSR-18/CMSR-31 reconciliation). Until it is restored, run the script above.
