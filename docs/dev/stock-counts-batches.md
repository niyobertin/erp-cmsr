# Stock counts, batches / expiry, closing stock (CMSR-47)

## Stock counts

`POST /api/v1/stock/counts` opens a count of one warehouse (one OPEN count per warehouse). The balances of the items
holding stock are snapshotted as `systemQty`. `PUT /counts/:id/lines` stores `countedQty` per item (0 allowed; an item
that is not on the count is added). `POST /counts/:id/post` books the result through `StockLedgerService`:

- `difference = countedQty − ledger balance NOW` (the snapshot plus every movement since, so sales made while counting
  do not show up as losses);
- difference > 0 → one movement `06`, difference < 0 → one movement `16`, remark `Stock count <no>`, source `COUNT`;
- both are reported to RRA with `saveStockItems` + `saveStockMaster` like any other movement;
- items that were not counted are left alone; a posted count is immutable.

The back-office counting screen (Inventory › Stock counts) shows at-opening, in-ledger-now, counted, difference and
variance value, takes a scan (adds 1 to the item with that barcode / code) or a typed quantity.

## Batches and FEFO

`StockBatch` holds the quantity per item, warehouse and batch of an item with `trackExpiry`.

- Stock in with an expiry date (manual purchase, adjustment `06`, …) creates or fills a batch; the batch number is the
  one given, otherwise `AUTO-yyyyMMdd` of the expiry date. For expiry-tracked items the expiry date is required on manual
  purchases and on stock-in adjustments (`EXPIRY_REQUIRED`). RRA-incoming purchases and transfers keep working without one;
  that stock is the "unbatched" remainder (balance − batches) and is used last.
- Stock out is split over the batches first-expiry-first-out inside the ledger. Each part is its own movement line
  carrying `batchId` and `expiryDate`, so RRA receives `itemExprDt` per batch. Sales (11), purchase returns (12) and
  transfers (13) skip expired batches (`STOCK_EXPIRED` when only expired stock is left); write-offs 14–16 may use them.
- `GET /stock/batches?itemId=&expiringWithinDays=` is the expiry report (Inventory › Expiry, colour-coded days left).
- `GET /pos/fefo-suggestion?itemId=` gives the till the batches in FEFO order; the POS cart line shows the first one.

## Closing stock and low stock

`GET /stock/closing?date=yyyy-MM-dd&warehouseId=` replays the ledger to 23:59:59 Africa/Kigali of that day: the
`balanceAfter` and `avgCostAfter` of each item's last movement line up to then. It equals the signed sum of the
movement lines to that point (covered by a test that replays independently).

`GET /stock/low` lists items with `qty < safetyQty` (Inventory › Low stock).

## Not built

The daily low-stock notification job: there is no notification model yet, so the list is pull-only for now.
