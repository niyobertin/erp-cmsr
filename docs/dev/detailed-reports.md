# Detailed reports (CMSR-78, RRA #25, Test T26)

`GET /api/v1/reports/detailed/:kind` with `kind` = `sales | purchases | stock | items | imports | vat`
(permissions `reports.all`, `audit.view`; branch data of the active branch). One table shape for all kinds:
`{ columns, rows, totals, truncated }`.

- **sales**: one row per signed receipt (APPROVED / REFUNDED) by `salesType` (default NORMAL), filters `q` (customer name / TIN)
  and `paymentTypeCd`. Refunds are negative, so the total is net.
- **purchases**: approved purchases and returns (negative), filters `q` (supplier / TIN), `paymentTypeCd`.
- **stock**: one row per movement line (type, source, warehouse, in / out quantity, value at cost, balance after), filters
  `itemId`, `sarTyCd`.
- **items**: the catalogue with price, cost, stock now and status; filters `q`, `categoryId`, `active`.
- **imports**: customs declaration lines, filters `statusCd`, `q`.
- **vat**: output VAT (signed normal sales less refunds) against input VAT (approved purchases less returns) per day or
  month (`groupBy`); `payable = output − input` (negative = VAT credit).

`from`/`to` are Kigali days (default: last 30 days). `format=csv|xls|pdf` downloads the same table; each download is audited
as `EXPORT`. Excel is written as SpreadsheetML (`.xls`), which Excel opens directly, so no spreadsheet library is needed;
CSV carries a UTF-8 BOM. At most 20,000 rows; `truncated` says when the list was cut.
Totals reconcile with the invoices and purchases (checked in `detailed.test.ts`).
Back-office: Reports › Detailed reports.
