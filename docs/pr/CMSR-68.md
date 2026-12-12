# CMSR-68 Cash shifts (open / close and reconciliation)

Step 40 · Not an RRA T-test by itself; it feeds the X/Z reports (CMSR-76) and T09 (split payments).

## What was built

**API** (`/api/v1/cash/shifts`, branch scoped, device initialized). Reading needs `cash.shift`, `cash.movement`, `accounting.manage` or `audit.view`; writing needs `cash.shift`.
- `POST /cash/shifts { openingFloat, note? }` opens the device's shift. One OPEN shift per device:
  - The device row is locked `FOR UPDATE` inside the transaction, so two tills or a double-click cannot open two.
  - A partial unique index (`CashShift_one_open_per_device`) is the database backstop.
  - No initialized device → 423 `DEVICE_NOT_INITIALIZED`; already open → 409 `SHIFT_ALREADY_OPEN` with the open shift id.
- `GET /cash/shifts/current` returns the device's OPEN shift, or null.
- `GET /cash/shifts?status=&page=&pageSize=` and `GET /cash/shifts/:id` return the shift with its reconciliation totals.
- `POST /cash/shifts/:id/close { countedCash, note? }`:
  - Locks the shift `FOR UPDATE`; already closed → 409 `SHIFT_ALREADY_CLOSED`.
  - **Expected cash is computed on the server** (opening float + cash sales − cash refunds + cash in − cash out). The client sends only the counted cash; variance = counted − expected.
  - A receipt still `PENDING_SIGNATURE` on the shift blocks the close with 409 `SHIFT_HAS_PENDING_RECEIPTS` (that cash is not reconciled yet).
  - Audit entry with before/after.
- Invoices are linked at Tx A (`SalesInvoice.shiftId`). The OPEN shift row is locked `FOR SHARE` for the duration of Tx A, so `close()` waits for the receipt instead of closing without it. TRAINING and PROFORMA invoices are linked but never counted in the drawer: totals read only `salesType = NORMAL` and `status = APPROVED`.
- `REQUIRE_OPEN_SHIFT` (config, default false) turns the link into a gate: a NS/NR without an OPEN shift is refused with 423 `SHIFT_REQUIRED` before an invoice number is used. The POS leaves the gate off until the business enables it; the shift is still linked for reconciliation.

**Back office**: *Sales › Cash desk*
- Current shift with opening float, cash sales, cash refunds, cash in/out, expected drawer, counted cash and variance. Sales/refunds counts and the sales total over every tender.
- Tender table per payment method (sales, refunds, net).
- *Open shift* (opening float + note) and *Close shift* (counted cash with a live variance, closing note).
- Shift history with All / Open / Closed tabs and paging.
- Loading, empty, error and no-branch states; labels, `role="dialog"`, `autoFocus`, error text and table captions for screen readers. The POS header links to the Cash desk.

## Acceptance criteria

- [x] **One open shift per device; a second open is refused.** Test: 201 then 409 `SHIFT_ALREADY_OPEN`; database partial unique index.
- [x] **A sale is linked to the shift and only the cash tender counts.** Test: 1,500 cash + 500 mobile money → `cashSales` 1,500, `saleTotal` 2,000, payments per method.
- [x] **A cash refund reduces the drawer.** Test: expected 6,500 → 5,500 after a 1,000 refund.
- [x] **Expected cash and variance are server-side.** Test: counted 6,900 against 7,000 → variance −100.00.
- [x] **A pending receipt blocks the close.** Test: VSDC down → 503 `VSDC_NO_ANSWER`, invoice PENDING → close 409 `SHIFT_HAS_PENDING_RECEIPTS`; after reconciling, close succeeds.
- [x] **`REQUIRE_OPEN_SHIFT` gates NS/NR.** Test: sale 423 `SHIFT_REQUIRED`, then 201 after opening.
- [x] **Permissions and isolation.** Cashier reads/opens; StockKeeper 403 on movement; Auditor reads the history but cannot write; another company cannot read the shift (404).
- [x] **UI** at 1366×768 with keyboard reachable dialogs and no colour-only status.

## Notes and out of scope

- The X and Z reports that consume these totals are step 55 (CMSR-76).
- `CashAccount` (bank/cash chart) is not touched: cash accounting entries start with CMSR-71 (step 62).
- A sale that lost its OPEN shift to a concurrent close is prevented by the `FOR SHARE` lock; if the shift is closed between the middleware and Tx A the flag re-checks and refuses.

## Verification (12 Dec 2026)

- API: 67 files, 531 tests passed; lint and typecheck clean.
- Back office: 16 files, 57 tests passed; lint and typecheck clean.
- New tests: `api/src/modules/cash/cash.test.ts` (7), `backoffice/src/features/cash/CashPage.test.tsx` (4).

## Base

Part of `integration/cmsr-remaining`; stacked on CMSR-63 (manual purchases).
