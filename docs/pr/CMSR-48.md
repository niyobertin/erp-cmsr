# CMSR-48 Weighted-average cost valuation

Step 45. Depends on step 21 (stock ledger), step 22 (adjustments and processing) and step 33 (`SalesInvoiceLine.costAmt`). All are on `main`.

## What was built

**Stock ledger (`api/src/modules/stock/stockLedger.service.ts`)**
- `nextAverageCost(oldQty, oldAvg, qty, unitCost)` computes `(oldQty × oldAvg + qty × unitCost) / (oldQty + qty)`, rounded half-up to 2 decimals with decimal.js. When `oldQty ≤ 0` the new average is the incoming unit cost.
- Every ledger line now stores `unitCost` and `avgCostAfter`. `StockBalance.avgCost` is written in the same statement as the quantity, inside the movement's transaction, under the existing row locks.
- Inbound cost per stock-in type, when the caller gives no `unitCost`:
  - 01 imports, 02 purchases, 04 transfers, 05 processing: the line's unit price
  - 03 returns, 06 adjustments: the current average
- Stock out (11–16) always leaves at the current average. While an item has no average yet, it uses the item's cost price.
- `post()` returns `lineCosts`, aligned with the input lines, so callers can store the cost they used.
- The empty `onStockIn` hook left by step 21 is replaced by this logic.

**Sales (`sales.service.ts`)**
- The sale's Tx B posts the stock-out before marking the invoice APPROVED, because approved lines are locked by the trigger from step 30. It then sets `SalesInvoiceLine.costAmt = qty × average at signing`. Service lines keep the cost-price estimate from Tx A.
- A normal refund (03) brings goods back at the original line's cost: `costAmt / qty` of the refund line, which is already the original's cost for the refunded quantity.

**Processing (`adjustments.service.ts`)**
- The produced item enters at what its components cost from stock: Σ(component qty × its average) / quantity produced. Previously it used the components' list cost prices.

**Reports (`api/src/modules/reports/`)**, readable with `reports.all` or `audit.view`, branch scoped
- `GET /reports/stock-valuation?warehouseId=&categoryId=&asOf=`
  - Without `asOf`, or for today: Σ `StockBalance.qty × avgCost`.
  - For a past Kigali day: the last ledger line of each item and warehouse up to the end of that day (`balanceAfter × avgCostAfter`). No replay is needed, and step 54's closing stock can reuse the same query.
- `GET /reports/margin?from=&to=&groupBy=item|category`
  - Net sales excluding VAT (`taxableAmt − taxAmt`) minus `costAmt`, for signed normal sales (APPROVED or REFUNDED), net of normal refunds.
  - Training, proforma and copy receipts are excluded.

**Back office**: *Reports › Stock valuation* and *Reports › Margin*
- Filters: warehouse, category, as-of date / date range, group by.
- Total value, a table with a total row, and CSV export.
- Margin shows totals and a labelled bar per category (the margin part darker, with the value and % printed next to each bar).
- Accessibility: explicit labels on date inputs, table captions and `scope`s, an `aria-live` total, and a keyboard-operable group-by radio group with a visible focus ring. Losses are shown in red alongside the minus sign.

## Acceptance criteria

- [x] **Stock valuation report equals Σ(qty × avgCost).** `costing.test.ts` compares the endpoint's total with Σ(qty × avgCost) computed from `StockBalance`, after purchases at two costs, a sale, a further purchase, a return and an incoming adjustment.

Also covered: the average after mixed purchase costs (115.00 → 124.00 → 123.57); the sale storing `costAmt` (4 × 115 = 460.00); the return entering at the original cost (115.00, not the current average); an adjustment-in not moving the average; as-of valuation from the ledger (10 × 100.00 = 1,000.00 a week earlier); margin by item (3 net units, 600.00 net sales, 345.00 COGS, 42.50 %); training and proforma excluded; processing cost from stock (60.00 per loaf); 403 for a cashier; company isolation; 400 for an inverted range.

## Migrations

- `20261210090000_weighted_average_cost`
  - Adds `StockMovementLine.unitCost` and `avgCostAfter`.
  - Backfills existing lines and non-zero balances from the item's cost price, so history has a starting cost. The ledger's append-only trigger is disabled only for this backfill and re-enabled in the same migration.

## New env variables

None.

## Verification

Run on 10 Dec 2026 against the mock VSDC with an isolated test database:
- API: 60 files, 488 tests passed; lint and typecheck clean.
- Back office: 11 files, 44 tests passed; lint and typecheck clean.
- Manual check at 1366×768 on a seeded dev database:
  - Live valuation: 20 × 115.00 = 2,300.00.
  - As of 4 Dec: 10 × 100.00 = 1,000.00.
  - Margin empty state; keyboard operation of the filters.

## Decisions

- **The export is CSV**, which Excel opens. An `.xlsx` export with exceljs can be added with the detailed reports (step 57).
- **The bar chart is plain HTML/CSS** with the values printed next to the bars. No chart library was added.
- **Purchases and imports pass their own `unitCost`.** They are steps 46–52. Until then, 01/02 default to the line's unit price.

## Base

Stacked on `feature/CMSR-54-proforma` (which builds on `chore/remove-build-artifacts`). Merge those first.
