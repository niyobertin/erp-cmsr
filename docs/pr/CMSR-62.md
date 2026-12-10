# CMSR-62 RRA incoming purchases inbox

Step 46 · RRA #70, #71, #74 · Test T22. Depends on step 41 (suppliers + item mapping), step 21 (stock ledger) and step 45 (weighted-average cost). All are present.

## What was built

**Data** (migration `20261210140000_purchases`)
- `RraIncomingPurchase`: one row per supplier invoice (unique branch + supplier TIN + supplier branch + invoice number), holding the raw `saleList` row and a NEW / ACCEPTED / REJECTED status.
- `Purchase` is extended in place, keeping the dashboard's columns. It gains the device's gap-free purchase number (`Device.lastPchsInvcNo`), the RRA fields, totals per tax type, status, supplier, warehouse and sync status.
- New `PurchaseLine` model.

**API** (`/api/v1/purchases/incoming`, branch scoped). Reading needs `purchases.manage` or `audit.view`; every write needs `purchases.manage`.
- `POST /sync`: `/trnsPurchase/selectTrnsPurchaseSales` with the branch's `lastReqDt`. Duplicates are ignored. The worker runs this every 15 minutes for each initialized branch device.
- `GET /`, `GET /:id`: detail with each line's mapped item.
- `POST /:id/accept`, one transaction under a row lock:
  1. Find or create the supplier by TIN.
  2. Map every line, using stored mappings or the ones given now. New mappings are remembered.
  3. Create the APPROVED purchase.
  4. Queue `savePurchases` first (payload as in the issue sample).
  5. Post stock in 02 at cost excluding VAT, which moves the weighted average and queues `saveStockItems` + `saveStockMaster`.
- `POST /:id/reject { reason }`: a CANCELLED purchase with no stock, plus `savePurchases` with `pchsSttsCd 04`.
- Outbox handlers mark a purchase SENT, or FAILED with the VSDC message.

**Back office**: *Purchases › RRA purchases*
- Status tabs, "Get new from RRA" and a review drawer.
- The drawer lists each line with a full-width item picker. Accept is refused until every line is mapped. Reject asks for a reason.
- Read-only for the Auditor.

## Acceptance criteria (T22)

- [x] **An accepted purchase returns 000 and stock rises immediately.** Stock and the average change in the accept transaction. In the test, the outbox is then sent to the stateful simulator, which records purchase 1 and remaining quantity 2, and the purchase becomes SENT. The same happened in a manual run of `pnpm harness` from the back office: purchase #1 SENT, simulator stock 4 → 6.
- [x] **Duplicate supplier invoices are ignored (unique key).** Test: a forced re-sync reports `duplicates: 1` and stores nothing new.
- [x] **Rejected purchases are sent with the cancelled status.** `pchsSttsCd 04` (Canceled, code class 11). **To be confirmed with RRA**, as the issue says.

Also covered:
- 422 `ITEM_MAPPING_REQUIRED` with the unmapped lines.
- The supplier is created from the TIN.
- The next invoice from the same supplier is mapped automatically (CMSR-41).
- Average cost: (7000 − 1067.80) / 2 = 2966.10.
- Outbox order: savePurchases → saveStockItems → saveStockMaster.
- A second accept or reject gets 409.
- Company isolation.
- Cashier 403; Auditor can read but not sync.

## Decisions

- **Inventory cost excludes VAT** (`taxblAmt − taxAmt`), because purchase VAT is reclaimed (Dr VAT receivable in step 62). Margin compares this cost with net sales excluding VAT.
- **ASSUMPTION:** on a rejection, lines that were never mapped are reported with the supplier's item codes.
- **AP and journal entries** arrive with step 62 (CMSR-71); supplier statements with step 50 (CMSR-42).

## Verification (10 Dec 2026)

- API: full suite passes; lint and typecheck clean.
- Back office: 14 files, 51 tests; lint and typecheck clean.
- Manual check at 1366×768 on the harness.

## Base

Stacked on `feature/vsdc-simulator`.
