# CMSR-45 Block sales above stock

Step 31 · RRA #53, CIS 7.30 · Test T10. Depends on step 21 (StockBalance) and step 17 (itemTyCd); both are present.

## What was built

**API (`apps/api/src/modules/sales/`)**
- **`stockCheck.service.assertSellable(tx, { companyId, warehouseId, lines })`**:
  - Adds up the quantity per item (the same item on several lines counts together).
  - Services (product type 3) skip the check.
  - Locks the goods' `StockBalance` rows `FOR UPDATE`, using the stock ledger's own `lockBalances`: same lock and same item order, so no deadlocks.
  - On a shortage: 422 `INSUFFICIENT_STOCK` with `details.lines = [{ itemId, itemCd, name, requested, available }]`, built by the ledger's existing `insufficientStock()`, so stock adjustments and sales report shortages in one format.
  - Step 33 calls it inside the transaction that creates the invoice, so two tills cannot both sell the last unit.
- **`checkStock(db, …)`**: the same answer without locks.
- **`GET /sales/stock-check?lines=<itemId>:<qty>,…&warehouseId=`** (`sales.create`, branch scope) for POS pre-validation. It returns `{ ok, warehouseId, lines: [{ …, service, sufficient }] }` and defaults to the branch's default warehouse.
- **`saleWarehouseId()`**: the given warehouse, which must be an active warehouse of the branch (otherwise 422 `WAREHOUSE_INVALID`), or the branch's default warehouse.

**Shared (`packages/shared/src/sales.ts`)**
- `stockShortages(details)` and `describeShortages(details)` ("Soda 33cl: 3 in stock, 3.5 asked"), for the POS and the back office.
- `stockCheckQuerySchema`.

## Acceptance criteria (T10)

- [x] **An over-stock good is blocked with a message; a service with 0 stock is allowed.** Both are tested.

## Decisions

- **`GET /sales/stock-check` passes the lines in the query string** (`itemId:qty`, comma-separated, up to 200), because a GET request should not carry a body.
- **The POS "line turns red" hint is not in this step.** The POS cart arrives in step 34 (CMSR-49), which calls this endpoint and `describeShortages`.

## Tests

`stockCheck.test.ts` (6):
- a good over stock blocked, with the details and the message
- a service with zero stock allowed
- repeated lines added up
- **two parallel tills selling the last unit: exactly one succeeds**
- an item of another company refused
- the endpoint: ok and short results, validation, permission

New shared fixture `src/test/salesFixtures.ts` (code lists, items, stock in), also used by step 33.

## Migrations / env

None.
