# PLU report (CMSR-77, RRA #24, CIS 21, Test T21)

`GET /api/v1/reports/plu?from=&to=&groupBy=item|category&categoryId=` (Kigali days, inclusive; permissions `reports.xz`,
`reports.all`, `audit.view`).

Per item: code, name, category, current VAT-inclusive unit price, tax type and rate, quantity sold, refunded and net,
VAT-inclusive amount net of normal refunds, and the stock left now in the branch's warehouses (null for services).
Grouped by category: the same sums per category, stock summed over the category's sold items (once per item).

Only signed normal receipts count (APPROVED / REFUNDED; NS and NR). Training, proforma and copy receipts are excluded.
The test reconciles the amounts with the invoice lines and the stock with `StockBalance`.
Back-office: Reports › PLU report, with CSV export.
