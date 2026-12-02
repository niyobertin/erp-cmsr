# CMSR-43 Stock ledger and RRA stock sync

Step 21. RRA #72, #73, #74 · Test T25. No git repository in this folder, so no PR was opened; this is the PR body.

## What was built
- **Models + migration `20261201100000_stock_ledger`**: Warehouse, StockBalance, StockSequence, StockMovement, StockMovementLine (fields from the issue, plus companyId, deviceId, custNm, syncError, createdById, createdAt, line expiryDate).
  - One default warehouse per branch (partial unique index). The migration creates it for every existing branch; branch create, the first organisation, the RRA branch sync and the demo seed create it for new ones; the ledger also creates it on first use.
  - Append-only triggers: ledger lines never change, movements change only `syncStatus` / `syncError`, nothing is deleted. CHECK constraints: qty > 0, regTyCd A/M, sarNo > 0.
- **`stockLedger.service.post(tx, input)`** (`apps/api/src/modules/stock/stockLedger.service.ts`), the only writer of stock:
  - sarTyCd must be an active class-12 code (`codes.assertValid`, now run on the caller's tx). 01–06 add stock, 11–16 remove it. SERVICE items are skipped (no rows, no messages; returns null when all lines are services).
  - Gap-free `sarNo` per branch: a row-locked upsert on StockSequence. It locks like `SELECT … FOR UPDATE` and is rolled back with the transaction.
  - StockBalance rows are created when missing and locked `FOR UPDATE` in itemId order (no deadlocks). An OUT that would go below zero answers 422 `INSUFFICIENT_STOCK` (details.lines: itemCd, available, requested), unless `allowNegative`.
  - Each line stores `balanceAfter`. taxableAmt = qty × unitPrice, taxAmt = round2(taxable × rate / (100 + rate)); header tax is computed per tax type on the type total. Rates come from TaxRate (class 04). **TODO STEP 25**: switch `stock.tax.ts` to packages/tax-engine.
  - In the same tx the outbox gets `/stock/saveStockItems` (path from `VSDC_STOCK_IO_PATH`), then one `/stockMaster/saveStockMaster` per distinct item with its final balance as `rsdQty`, each with `dependsOn` = the stock I/O row.
  - `onStockIn(tx, line)` hook is empty; STEP 45 adds weighted-average cost.
  - `branchStockDeviceId()`: no initialized device → 423 `DEVICE_NOT_INITIALIZED`. Every stock change must be reported, so none is posted without a device.
- **Outbox handlers** (`stock.onSent.ts`, registered by the worker): movement SENT once all its messages are SENT; FAILED with the VSDC error when one goes DEAD.
- **Routes** (requirePermission + branchScope, OpenAPI documented): `GET /stock/warehouses`, `GET /stock/balances?warehouseId=&q=&lowOnly=`, `GET /stock/movements?itemId=&sarTyCd=&sourceType=&from=&to=`, `GET /stock/movements/:id` (lines + VSDC messages).
- `GET /items/lookup` now has branchScope and fills `availableQty` (null for services). `GET /items/:id/stock` returns the ledger balance per branch the caller is assigned to.
- **ESLint rule** (`eslint.config.js`): no Prisma create/update/upsert/delete and no raw `INSERT/UPDATE/DELETE` on StockBalance, StockMovement or StockMovementLine outside `stockLedger.service.ts`. Two justified `eslint-disable` lines: the onSent sync-status update, and the trigger test.
- `packages/vsdc-types`: SaveStockItemsBody / SaveStockMasterBody rewritten to the real payloads (the old shapes were placeholders, unused).
- **Back office**, Inventory menu: Stock balances (search, warehouse filter, qty, unit, safety qty, low/negative highlight, CSV export) and Stock movements (filters: item, class-12 type, source, dates; type labels from class 12; source link; RRA badge; detail drawer).

## Acceptance criteria
- [x] Every movement accepted with 000, in order. The outbox holds stock I/O then stock master (dependsOn). Tests cover the worker sending in that order, the movement going SENT, and the stock master waiting while its stock I/O is failing.
- [x] Sum of ledger lines always equals StockBalance.qty. Property test: 40 random IN/OUT movements over 3 items, checked after every step; plus a concurrency test (8 parallel OUTs on 5 in stock → exactly 5 succeed, balance 0).
- [x] Exact saveStockItems JSON asserted against the issue sample (2 × 10 × 3500, B: taxAmt 5338.98, totTaxAmt 10677.97).

## Migrations
- `20261201100000_stock_ledger` (tables, indexes, triggers, default warehouse backfill)

## Env
- None new. `VSDC_STOCK_IO_PATH` (already in `.env.example`) is now used.

## Decisions
- Quantities are sent to the VSDC with up to 3 decimals (Decimal(13,3)), so the RRA balance matches the ledger exactly; amounts with 2. `pkg` = qty (no package conversion is kept).
- No device → 423 rather than posting without reporting (safer for fiscal compliance).
- Balances list every stocked item × warehouse, including never-moved items (qty 0); deactivated items appear only while they still hold stock.
- The old dashboard placeholder `BranchStockItem` is untouched (the dashboard reads it until its own step).

## Left for later steps
- Tax engine (STEP 25), weighted-average cost in `onStockIn` (STEP 45), sales/refund/purchase/import/transfer/count callers (their steps), and the "used in a document" item lock check (`items.service.isUsedInDocuments`).

## Screenshots
`docs/pr/cmsr-43-44-screenshots/`: movements.jpg, movement-drawer.jpg.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
