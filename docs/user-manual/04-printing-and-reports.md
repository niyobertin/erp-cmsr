# 4. Printing and reports

## Printing
Receipts print on an 80 mm or 58 mm thermal printer (ESC/POS) or, when no printer is set up, through the browser. Configure printers in **Settings > Printers** (name, paper width, network address). The same receipt can also be downloaded as an **A4 PDF** or an **80 mm PDF** from the invoice panel.

Each signed receipt has: the RRA logo block, your trade name, address and TIN, the lines with tax labels (A, B, C, D), totals per label, the payments, the number of items, the **SDC information** (date and time of signing, SDC id, receipt number such as 1/7 NR, internal data, signature) with a QR code, and a last block with the CIS receipt number, MRC and CIS version.

**Print recovery.** If printing fails (paper out, printer off), nothing is lost: open the invoice and print again. The original is marked as printed only when the print succeeds; after that it can only be printed as a copy. Downloading the PDF of a sale or refund also counts as handing over the original.

## X and Z reports (Reports > X / Z reports)
- **X report**: the day so far. It prints and changes nothing. It shows normal sales and refunds with counts and totals per tax label, taxes, payments by method, discounts, items sold and the copy, training and proforma counts.
- **Close the day (Z report)**: the same figures, numbered (Z 1, Z 2, …), stored and written to the electronic journal. A day can be closed once; receipts issued afterwards go into the next Z. The next receipts carry the new report number. If a day is skipped, the next Z covers everything since the previous one. A sale that was waiting for the VSDC when the day was closed is counted by the report of the period in which it was signed.

![X and Z reports](screenshots/daily.png)

## PLU report (Reports > PLU report)
Quantity and amount sold per **item** or **category** for a date range, net of refunds, with the **stock left now**. Export to CSV.

Each item shows the price it was sold at ("(avg)" when it varied), the quantity sold, the amount, and the stock left at the end of the chosen period.

![PLU report](screenshots/plu.png)

## Detailed reports (Reports > Detailed reports)
Sales, purchases, stock movements, items, imports and a **VAT summary** (output VAT against input VAT) for a date range. Every table exports to **CSV, Excel and PDF**.

![Detailed reports](screenshots/detailed.png)

## Electronic journal (Reports > Electronic journal)
An append-only copy of every printed receipt and report, each entry chained to the one before it. **Verify chain** checks that nothing was changed, and **Export** downloads the journal as a zip.

![Electronic journal](screenshots/journal.png)

## Other reports
**Stock valuation** (quantity × average cost) and **Margin** (sales against cost).
