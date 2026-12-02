# CMSR-44 Stock adjustments and processing

Step 22. Test T25. Builds on CMSR-43 (stock ledger) and CMSR-37 (BOM). No git repository, so this is the PR body.

## What was built
- **Migration `20261201110000_stock_adjustments`**: StockAdjustment { id, companyId, branchId, warehouseId, sarTyCd, reason, movementId (unique), createdById, createdAt }. CHECK reason ≥ 5 characters; append-only trigger.
- **`POST /stock/adjustments`** (stock.adjust, branchScope, audit): sarTyCd 06 / 16 / 15; reason 5–400 characters; qty > 0 with up to 3 decimals; no duplicate items; warehouse defaults to the branch default.
  - unitPrice = warehouse avgCost when > 0, otherwise item costPrice (avgCost stays 0 until STEP 45).
  - Posted through `stockLedger.post` (sourceType ADJUSTMENT, regTyCd M, remark = reason, allowNegative false). Services → 422 `SERVICE_HAS_NO_STOCK`.
  - Audit row `CREATE StockAdjustment` with the reason, sarNo and lines, in the same tx.
- **`POST /stock/processing`** `{ parentItemId, qty, warehouseId?, reason? }` (stock.adjust, audit `StockProcessing`). One transaction: OUT 14 for every BOM component (component qty × qty, at its cost), then IN 05 for the finished item at the BOM unit cost. Both movements share sourceType PROCESSING and one processing id.
  - Any short component rejects the whole run: 422 `INSUFFICIENT_STOCK` listing every short component.
  - No BOM → 422 `BOM_EMPTY`; inactive parent → 422 `ITEM_INACTIVE`.
- **`GET /stock/adjustments?from=&to=&type=`**: history with lines, value, sarNo and RRA status.
- **Back office**, Inventory:
  - Adjustments: type select (class-12 labels for 06/16/15), warehouse, reason, item lines showing current and resulting balance (red when negative), confirm dialog, history table that opens the movement drawer.
  - Processing: finished-item search, qty, warehouse, remark, component consumption preview (per unit, needed, available, short warnings, unit cost, value produced). Confirm before producing. Recent processing runs listed below.

## Acceptance criteria
- [x] Requires stock.adjust (Cashier → 403, StockKeeper → 201); reason mandatory (missing / < 5 characters → 400) and audited (AuditLog row with the reason).
- [x] Outgoing adjustment cannot make stock negative (422 `INSUFFICIENT_STOCK`, nothing written).
- [x] Each posts a StockMovement + saveStockItems + saveStockMaster (dependsOn), asserted in tests; processing creates both movement types with correct balances, and its outbox rows are in order (OUT messages before IN messages).

## Migrations
- `20261201110000_stock_adjustments`

## Env
- None.

## Decisions
- The issue table also lists 05/14. Following the coding prompt, those are used only by `/stock/processing`, not by manual adjustments.
- Processing runs are not stored in a separate table; both movements carry the processing id (sourceId) and the audit row lists the whole run.

## Screenshots
`docs/pr/cmsr-43-44-screenshots/`: adjustment-form.jpg, adjustment-posted.jpg, processing-short.jpg.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
