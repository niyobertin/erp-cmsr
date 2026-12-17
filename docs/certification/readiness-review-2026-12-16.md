# RRA certification readiness review, 16 Dec 2026

**Verdict: not ready to submit.** Branch `feature/CMSR-83-certification-tests` (95a92a4).

Sources: the VSDC API specification v1.0.5, the CIS for VSDC technical specification (2018), the extracted application tables (compliance rows 1–75) and the six report templates. The `.xlsb` itself was not opened; its extracted PDF was used.

Numbers after `#` are rows of the compliance table. `§` is an article of the CIS specification.

## Update: printing blockers (B1–B5) fixed, not yet committed

| # | Fix |
|---|---|
| B1 | The API hands over the original of a sale or refund once, by print or PDF. Correction to the finding below: the Invoices page already issued a copy on a second download; the POS, wholesale and sales-order screens and the API itself did not stop it. |
| B2 | A4 and 80 mm PDFs print the warning after the totals on CS, CR, TS, TR and PS, with larger titles and a watermark. The browser-print template too. **Changed 18 Dec to match the sample invoices:** the warning now prints under the items, above the totals, and there is no watermark. |
| B3 | Thermal receipts send the logo file as an image. **The bundled file is a generic "RWANDA" stamp, not the RRA logo: replace `api/assets/invoice/rra-ebm-logo.png` with the official one.** |
| B4 | Titles and the warning print double width and height. |
| B5 | The warning now follows the tax calculation on roll receipts. |

Still to check: a real printer (M1, M5 in `manual-checks.md`). B6–B12 and the items in section 3 are open. The findings below describe the code before these fixes.

## Update: data blockers (B9–B12) fixed, not yet committed

| # | Fix |
|---|---|
| B9 | A Z report counts receipts by the time they were signed. A sale signed after a Z goes into the next one. It was sent to RRA with the earlier report number (`rptNo`); ask RRA whether that matters. |
| B10 | A refund sends its own payment method, and the method is checked against the RRA codes. |
| B11 | A supplier refund is accepted against a chosen original purchase: stock goes out and `rcptTyCd R` is sent. How RRA expects `orgInvcNo` and the status code here should be confirmed on the Test VSDC. |
| B12 | If a row from RRA cannot be read, the request date does not move and the screen says so. |

B6–B8 and the items in section 3 are open.

## Update: B6–B8 fixed, not yet committed

| # | Fix |
|---|---|
| B6 | The buyer mobile is required on every sale, training sale and proforma, with or without TIN. The setting remains, now on by default. Wholesale invoices and sales-order invoicing have a mobile field. |
| B7 | The purchase code shows on the RRA purchase before accepting, on the purchase, and in the purchases report; a manual purchase can record one. |
| B8 | X and Z PDFs give taxable and tax amounts per tax rate, amounts of copies, training and proforma, the CIS name and version, and the report number. This departs from RRA's sample template where the specification asks for more. |

All 12 blockers are addressed. The items in sections 3, 5 and 6 are open.

## Update: major findings M1–M10, not yet committed

| # | Result |
|---|---|
| M1 | "Request Date" is the date the request to RRA brought the record; a manual purchase shows "-". |
| M2 | The Imports screen has an optional request date again; left empty, it continues from the last request. |
| M3 | With one company address line, the header adds the place of sale (branch sector and district, else its location or name). |
| M4 | One Z per business day. A Z belongs to the day of its last receipt, so closing yesterday in the morning still allows tonight's. |
| M5 | **Withdrawn: the finding was overstated.** Every sale of a branch goes to one device (the oldest active one) and a device cannot be deactivated, so no receipt can be left out. Support for several devices per branch does not exist. |
| M6 | PLU has an amount column and total, the price sold at ("(avg)" when it varied) and the stock at the end of the interval. |
| M7 | A company without its own logo prints none. |
| M8 | Internal data and signature print in groups of four. The A4 layout still differs from the journal text. |
| M9 | The sales report shows the SDC receipt number. |
| M10 | X and Z text shows payment names. |

## 1. What was run

| Check | Result |
|---|---|
| Typecheck, lint | pass |
| Unit and API tests | 1 failure in 756 API tests (`proforma.test.ts`, "emails the signed A4 PDF and expires…"); it passes when the file runs alone, so it depends on test order. Backoffice 165, shared 65, renderer 52, tax engine 29, VSDC types 2 all pass |
| Certification suite (`cert:run`) | 32 of 32 pass, against the mock |
| Sample render | one CS receipt text and one CS A4 PDF |
| Not done | no run against the RRA Test VSDC, no click-through of the running app, no real printer, no QR scan |

Passing tests do not show compliance here: several failures below are in output that no test inspects.

## 2. Blockers: a certifier would fail these

| # | Finding | Rows | Where |
|---|---|---|---|
| B1 | **The original can be issued any number of times.** "Download PDF" serves a signed invoice with no print claim and no COPY mark, even after the original was printed. Only the Print button is limited. | #29, #30, §7.18 | `sales.controller.ts:169`, `sales.service.ts:2329` |
| B2 | **The A4 invoice never prints "THIS IS NOT AN OFFICIAL RECEIPT"** on CS, CR, TS, TR or PS. The 80 mm PDF prints it only for TS, TR, PS. It also has no COPY watermark. Seen in the rendered sample. The proforma test passes because it checks the HTML template, which is not what produces the PDF. | #55, §11 | `invoicePdf.ts:175`, `:422`, `:581` |
| B3 | **No RRA logo on thermal receipts.** The `[RRA LOGO]` line is dropped and no printer command replaces it. On-screen previews are given no logo either. | #32, §7.29 | `escpos.ts:72` |
| B4 | **COPY / TRAINING / PROFORMA and the warning are normal size on thermal paper.** The renderer marks them double-size, but the text sent to the printer loses it. | #55, §11 | `receipt.ts:382` |
| B5 | **On roll receipts the warning is above the totals.** Row #55 wants it after the tax calculation and at the bottom. The specification's own examples show it above TOTAL, so confirm with RRA; the written text says below. | #55 | `receipt.ts:248` |
| B6 | **Client mobile is optional on a sale without TIN** (setting is off by default). With TIN, mobile is never required. | #35 | `settings.ts:30` |
| B7 | **Purchase code is not managed on purchases.** It is stored from RRA purchases but not shown before accepting, and the purchase screens have no field or column for it. | #38 | `incoming.service.ts`, backoffice `features/purchases` |
| B8 | **X and Z PDFs omit required figures:** taxable and tax amounts per tax rate (they are split by payment method), amounts of copies, training and proforma receipts, CIS name and version, and the Z number. RRA's sample template omits the same things, but the specification requires them. The printed thermal text has per-rate figures. | #20, §18–19 | `rraPdf.ts:50` |
| B9 | **A sale signed after a Z report is in no Z report.** The period filter uses the confirmation time, so a sale queued offline, then signed after the Z closed, is skipped by that Z and by the next. Found by reading the code, not reproduced. | #20 | `xz.service.ts:54` |
| B10 | **Every refund is sent to RRA as paid in cash** (`pmtTyCd` 01), whatever method was chosen. | #26 | `sales.service.ts:1901` |
| B11 | **A supplier refund would be booked as a purchase.** `rcptTyCd` from RRA is not read, stock goes in, and `rcptTyCd P` is sent back. | #70, #71, #74 | `incoming.service.ts:75`, `:312` |
| B12 | **RRA rows that fail validation are dropped silently and the request date still advances**, so they are never fetched again (purchases and imports). | #66, #70 | `incoming.service.ts:127–134`, `imports.service.ts:100–108` |

## 3. Major: likely to be raised

| # | Finding | Rows |
|---|---|---|
| M1 | Imports report "Request Date" shows the declaration date; Purchases report "Request Date" shows the booking date. In your template it is the date of the request to RRA (`rraLists.ts:124`, `:166`). | #25 |
| M2 | The Imports screen has no request-date field, so you cannot show that an older date is refused. The API does refuse it. | #67 |
| M3 | Receipt header needs at least 3 lines; only one address line is mandatory (`receipt.ts:155`). | #33 |
| M4 | Z report can be taken many times a day. The project rule and the "daily report" definition expect once. | #20 |
| M5 | With two devices in a branch, X and Z cover only the oldest one (`xz.service.ts:30`). | #20 |
| M6 | PLU PDF has no amount column, although §21 asks for amounts collected. "Unit Price" is today's price, not the price sold at; "Remain Quantity" is today's stock, not stock at the end of the interval (`costing.service.ts:214`). | #24 |
| M7 | A company without its own logo prints a bundled sample logo on its invoices (`invoicePdf.ts:787`). | |
| M8 | A4 invoice prints internal data and signature without the dashes every 4 characters, and differs from the journal text. | #44, §7.24 |
| M9 | Sales report "Receipt Number" is the CIS invoice number, not the SDC receipt number. | #25 |
| M10 | X/Z printed text shows "Method 01" instead of the payment name. | #20 |

## 4. Purchase code and its validity time

What works for sales: a buyer TIN needs 9 digits, a name and a 6-character code; VSDC answers 881, 882, 883 and 884 are mapped to the right field; a refused sale prints nothing.

- **None of the documents you gave states how long a purchase code is valid.** The system stores no expiry and relies on RRA answering 882 or 883. Ask RRA for the validity period.
- A sale waiting offline keeps its code and is signed later, when the code may have expired.
- Refunds and copies resend the original code. The mock accepts that; confirm the Test VSDC does not answer 883.
- Purchases: see B7.

## 5. Confirm with RRA before the test

1. Specification 1.0.5 has "Send only 'N' type" next to `salesTyCd`, while the system sends C, T and P for copy, training and proforma. A strict VSDC would refuse them.
2. `qty` is 13,2 in the API; the system can send 3 decimals.
3. §7.17 says an original can be cancelled only once; the system allows several partial refunds.
4. Whether the sample report templates or the specification wins where they differ (B8, M6).

## 6. Application pack

- Never run on the official VSDC (needs WAR, approved TIN, branch and device serial).
- Official T01–T28 definitions are not in the repository; the test mapping is inferred from Jira.
- Owner documents pending: business registration, RSSB and RRA clearance certificates, physical address. Warranty statement is still a template.
- The form lists a "Tool to manage database" and CIS software on optical disk; the checklist has the disk as open and does not list the database tool.
- `matrix.md` (12 Dec) is out of date, and `compliance-matrix.json` should not claim the rows above until they are fixed.

## 7. Found working (code and mock tests only)

VSDC initialization, codes, item classes, item codes, customer lookup, notices; NS, NR, CS, CR, TS, TR, PS signing with separate counters; no receipt when the VSDC is down; approved invoices locked; refund minus signs and original reference; tax labels and rounding; QR format; stock movements then stock master; journal.

## 8. Suggested fix order

1. B1–B5 (what is printed), with tests on the real PDF and ESC/POS output.
2. B9–B12 (wrong or lost data).
3. B6–B8, then M1–M6.
4. Run on the RRA Test VSDC with the printed checks in `manual-checks.md`.
