# CMSR-63 Manual purchases and purchase returns

Step 47 · Test T23. Depends on step 46 (CMSR-62: purchase records, savePurchases outbox) and step 45 (weighted-average cost).

## What was built

**API** (`/api/v1/purchases`, branch scoped). Reading needs `purchases.manage` or `audit.view`; writing needs `purchases.manage`. Both create routes need an `Idempotency-Key`.
- `POST /`: a manual purchase from a supplier without EBM (regTyCd M, rcptTyCd P, APPROVED).
  - VAT-inclusive prices are taxed with each item's tax type by the tax engine.
  - One transaction: the device's next purchase number → purchase + lines → outbox `savePurchases` → stock in 02 at cost excluding VAT (moves the weighted average; queues saveStockItems + saveStockMaster).
  - Refuses: an unknown or deactivated supplier, a deactivated item, a future date.
- `POST /:id/return { reason, lines: [{ itemSeq, qty }] }`: a return document (rcptTyCd R, status REFUNDED, `pchsSttsCd 05`, `orgInvcNo` = the purchase number) with its own purchase number.
  - Stock out 12 at the current average. It is refused when the stock is no longer there.
  - The original purchase is locked `FOR UPDATE`. A line can never be returned beyond what was purchased minus earlier returns (422 `RETURN_EXCEEDS_PURCHASED` with what is still available). Concurrent returns are serialised.
  - A return cannot itself be returned.
  - Return lines keep the original's itemSeq in the database (for the running total); the VSDC gets them renumbered 1..n.
- `GET /?kind=purchase|return&q=` lists every numbered purchase document (manual, from RRA, returns).
- `GET /:id` returns the detail with the quantity still returnable per line.
- Migration `20261210160000_purchase_returns`: `Purchase.originalPurchaseId`.

**Dashboard**
- The Purchases KPI, the daily chart and the recent list now count purchases net of returns and leave out rejected RRA purchases (CANCELLED). Before, every purchase row was added up.

**Back office**: *Purchases › Purchases*
- List with All / Purchases / Returns tabs, search and RRA status (Waiting to send / Sent to RRA / RRA refused).
- *New purchase* form: supplier, date, supplier invoice number, payment method, item lines with quantity, VAT-inclusive price and discount, and a live total. Validated with the shared schema.
- Detail panel with *Return to supplier*: quantity per line limited to what is left, and a reason.

## Acceptance criteria (T23)

- [x] **Manual purchase accepted (000); stock and average cost update.** Test:
  - 10 × 1,180 (B) and 4 × 900 −10 % (A) give 15,040.00 with 1,800.00 VAT.
  - Average cost is 1,000.00 and 810.00.
  - The exact savePurchases JSON (regTyCd M, pchsSttsCd 02) is sent to the stateful simulator, and the purchase becomes SENT.
- [x] **A return reduces stock; you cannot return more than purchased.** Test:
  - A return of 3 is document #2 (R, orgInvcNo 1, pchsSttsCd 05, 3,540.00) and stock goes 10 → 7.
  - A return of 8 out of the 7 left is refused.
  - Concurrent returns of the same 4 units: one 201, one 422.
  - A return beyond the stock now on hand is refused with INSUFFICIENT_STOCK.
  - **Reducing AP** is the journal entry of step 62 (CMSR-71). Until then the return is recorded and reported to RRA, but no AP balance exists yet.

Also covered: an idempotent replay books nothing twice; unknown supplier 404; future date 422; empty purchase 400; cashier 403; Auditor reads only.

**Manual check** on the harness at 1366×768, as the stock keeper:
- Recorded purchase #2 (5 × 2,360) and returned 2 units as #3.
- All three documents went to the simulator (purchases 1–3), and its stock is 9.

## Notes

- **Older demo purchases:** purchase rows created before this step (demo seed) have no purchase number. Their new `syncStatus` column shows PENDING but they are never sent, and the list hides them.
- **Supplier branch:** `spplrBhfId` is set to 00 when the supplier has a TIN; there is no supplier-branch field yet.

## Verification (10 Dec 2026)

- API: 66 files, 524 tests passed; lint and typecheck clean.
- Back office: 15 files, 53 tests passed; lint and typecheck clean.

## Base

Stacked on `feature/CMSR-62-incoming-purchases`.
