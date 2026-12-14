# Inter-branch stock transfers (CMSR-46, step 53, RRA #72 #74)

Two steps, both reported to RRA through `StockLedgerService` (saveStockItems + saveStockMaster).

1. **Send** `POST /api/v1/stock/transfers` `{ toBranchId, fromWarehouseId?, note?, lines: [{ itemId, qty }] }` (stock.transfer, audited, branch = the active branch): posts an OUT movement **13** (Outgoing - Stock Movement) with `custTin` = the company TIN and `custBhfId` = the receiving branch's bhfId, at the average cost. Stock cannot go below zero. The transfer is `SENT`; the goods are "in transit" (in neither branch).
2. **Receive** `POST /api/v1/stock/transfers/:id/receive` `{ warehouseId?, lines: [{ itemId, receivedQty }] }` (only the receiving branch, once): posts an IN movement **04** (Incoming - Stock Movement) for what arrived, **at the sender's unit cost** (so the receiver's weighted average moves with the sender's cost). Every item needs a received quantity (0 up to the sent one; more than sent is refused). `RECEIVED` when everything arrived, `DISCREPANCY` when a line is short: the per-line difference is kept and shown to both branches. Goods that did not arrive are not booked anywhere. Nothing arriving at all books no movement.

Reads: `GET /stock/transfers?direction=in|out&status=`, `GET /stock/transfers/:id`, `GET /stock/transfers/destinations` (the company's other active branches). Only the sending and the receiving branch see a transfer.

## RRA side ("seen on RRA")
The worker asks `/stock/selectStockItems` for every initialized branch every 15 minutes (`SyncState` `stockMoves:<branchId>`); `POST /stock/transfers/sync` does it on demand. Rows from our own TIN and a sender branch are matched to the transfer by the sender's `sarNo` and the transfer is marked `seenOnRraAt`. This only informs the screen: a transfer between branches of this ERP can be received at once, without waiting for it.

## Back office
Inventory › **Transfers**: tabs Sent / Received / All, status filter, **New transfer** (destination, items with the available quantity, note), **Receive** (sent vs received inputs, the missing quantity highlighted), a "Seen on RRA" badge, details, and **Check RRA**.

## Not built
The spec suggests posting a transit loss as an adjustment 16 at the sender: the sender already booked the full quantity out, so a loss is simply "not received". The discrepancy is on record; writing it off in the accounts is for the accounting steps.
