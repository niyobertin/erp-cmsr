# X and Z reports (CMSR-76, RRA #20, CIS 18–20, Test T20)

- `GET /api/v1/reports/x` — everything since the last Z (or the first receipt). Changes nothing; repeatable.
- `POST /api/v1/reports/x/print` — same figures, written to the electronic journal (label `X`) because it is printed.
- `POST /api/v1/reports/z` — closes the period: numbered per device (`reportNo`), stored in `ZReport` (append-only trigger)
  and journaled (label `Z`) in one transaction. The device row is locked, so two Z reports never share a number.
- `GET /api/v1/reports/z` and `/z/:no` — history and one report (`data` + `printedText`).
- Permissions: create needs `reports.xz` (Cashier has it); reading also `reports.all` and `audit.view`.

**The Z number is the `rptNo` of the receipts.** Every receipt gets `zReportNo = last Z number + 1` when it is created, so
receipts issued after Z #3 carry 4 until Z #4 closes them. A Z report covers `[previous Z's periodTo, now)`, so a skipped
day is simply included in the next report (CIS 20).

Figures come from signed receipts (APPROVED / REFUNDED) of the device by confirmation time: normal sales and refunds
(total, count, per tax label, taxable and tax per rate, payments per method), items sold, discounts, copies (CS+CR),
training (TS+TR), proforma (PS), opening floats of shifts opened in the period, and "incomplete sales" (normal sales created
in the period that never got a VSDC signature). `nsTotalByGroup` is the VAT-inclusive total of each tax label, as RRA's `taxblAmt`.

Edge: a sale created just before a Z but signed just after it keeps the old `rptNo` and is counted by the Z of the period
it was signed in; the report text shows it under "incomplete sales" of the earlier Z.

Printing: the text is fixed-width (40/48 columns from the receipt width setting) and the back-office opens the browser print
dialog for it; sending it to the ESC/POS printer is not wired yet.
