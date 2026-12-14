# Import declarations inbox (CMSR-66, step 51, RRA #66 #67, test T24)

- `POST /api/v1/rra/sync/imports` `{ lastReqDt? }` (imports.manage, audited as `UPDATE SyncState`): calls `/imports/selectImportItems` for the branch.
- `GET /api/v1/imports?status=&from=&to=&q=` and `GET /imports/:id` (imports.manage, purchases.manage, reports.all, audit.view). `rwfValue = fcurAmount × fcurRate`.
- The worker syncs every initialized branch device **hourly**.

## Request-date rule
The saved request date is `SyncState` `imports:<branchId>` and moves to the start time of every successful request (000 or 001). A manual `lastReqDt` (yyyyMMddHHmmss or yyyy-MM-dd) must be **later** than the saved one, otherwise `422 REQUEST_DATE_TOO_OLD` ("Request date must be later than <saved>") and RRA is not called. The very first sync (nothing saved) accepts any date. A later manual date makes RRA skip declarations in between: use it deliberately.

## Storage
One `ImportItem` per declared item, unique by company + task + declaration date + item sequence. A repeated sync updates the row (idempotent). Rows that do not fit the VSDC shape are skipped. **A status 3 (approved) or 4 (cancelled) set here is never overwritten by a sync, and neither are `mappedItemId` and `landedCost`**: mapping, approving and cancelling are CMSR-67 (step 52).

Status labels (code class 26): 1 Unsent, 2 Waiting, 3 Approved, 4 Cancelled.

## Back office
Purchases › **Imports**: table (declaration date and no., HS code, item, quantity, supplier, agent, foreign amount, RWF value, status), filters, and **Sync now** with an optional request date that shows the refusal message for an older date.

# Map, approve or cancel (CMSR-67, step 52, RRA #68 #74)

- `POST /api/v1/imports/:id/map` `{ itemId, landedCost, warehouseId?, conversionFactor? }`: only while the status is 1 or 2. `landedCost` is the **total RWF of the line** (> 0). If the declared unit (e.g. KG) differs from the item's unit (e.g. BG) a `conversionFactor` (our quantity per declared unit) is required (`UNIT_CONVERSION_REQUIRED`). Services cannot be mapped.
- `POST /api/v1/imports/:id/approve` `{ remark? }`: needs a mapping (`IMPORT_NOT_MAPPED`). One transaction: status `3`; the outbox gets `/imports/updateImportItems` (status 3 with `itemCd`/`itemClsCd`, the modifier) **first**, then the stock movement `01` (Incoming - Import) at unit cost = landed cost ÷ (declared quantity × factor), then `saveStockItems` (depending on the update row) and `saveStockMaster`. The weighted average cost moves.
- `POST /api/v1/imports/:id/cancel` `{ remark }` (reason required): status `4`, the update message with 4, no stock.
- A decision is final (`409 IMPORT_ALREADY_DECIDED`); a later sync never overwrites it. The row shows whether RRA has received it (`syncStatus`: pending / sent / failed with the VSDC message).
- `accountingHook.postImport` (Dr Inventory / Cr AP or Customs payable) is a no-op until CMSR-71.

## Back office
Purchases › Imports: per-row **Map** (item search, landed cost, warehouse, unit conversion when needed), **Approve** (confirmation naming the stock and cost; disabled until mapped) and **Cancel** (reason). "Create the item from this import" is not built: the map dialog links to Catalogue › Items.
