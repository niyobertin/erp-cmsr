# CMSR-58 Receipt renderer

Step 27 · RRA #17, #18, #32–#36, #46, #48, #49, #52, #55, #56 · Test T18. Depends on step 25 (TaxTotals) and step 26 (QR, dash4, formatCounter); both are present.

## What was built

`packages/receipt-renderer/src/receipt.ts` (pure functions):

- **`renderLayout(input)`** returns typed blocks in print order, for the A4/A5 PDF of step 35.
  - Block types: `logo`, `center`, `text`, `separator`, `pair`, `item`, `discount`, `qr`.
  - Titles and the "not official" warning carry `emphasis: 'double'`, so the PDF can draw them at ≥ 2× size and ESC/POS at double height.
- **`renderText(input)`** prints the same layout for 40- (58 mm) or 48-character (80 mm) rolls.
  - Long names and messages wrap; no line goes past the width.
  - The QR prints as a `[QR]` line and the logo as `[RRA LOGO]`; the printer (step 35) draws the images there.
- **Block order** (CIS spec 4, 7.24; examples on pages 6–10):
  1. logo
  2. header: trade name, address lines, TIN
  3. [COPY / TRAINING MODE / PROFORMA]
  4. [REFUND, REF. NORMAL RECEIPT#, REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT]
  5. top message
  6. client TIN, name, mobile
  7. items: `1000.00x 1.00 1000.00A-EX`, then a `discount -25%  5040.00` line when there is a discount
  8. [THIS IS NOT AN OFFICIAL RECEIPT]
  9. TOTAL, TOTAL A-EX, TOTAL B-18.00%, TOTAL TAX B, TOTAL TAX
  10. payments and ITEMS NUMBER
  11. [title again]
  12. SDC INFORMATION: date, time, SDC ID, RECEIPT NUMBER A/B RT, internal data and signature (dashed), QR
  13. CIS block: receipt number, date, time, MRC, CIS version
  14. bottom message
- **Tax labels:** a label with a rate > 0 always prints (even at 0.00). 0 % labels (A, C, D) print only when a line uses them.
- **Refunds (NR, CR, TR):** every amount is negative; quantities and unit prices stay positive, as in the spec.
- **TS, TR and PS** print no internal data, signature or QR. **PS** prints no payments or item count, as in the spec example.
- **`RendererError`** lists every missing or invalid mandatory field: company TIN and address, lines, payments, the original receipt number for refunds, SDC data, signature and QR on signed labels, and the CIS block. A non-compliant receipt is never rendered.
- **`<ReceiptPreview text qrDataUrl? logoUrl? />`** in `@cmsr/shared/react`: a monospace preview for the back office and the POS.

## Acceptance criteria

- [x] **Golden files reproduce the NS, NR, CR, TS and PS examples from the CIS spec, pages 6–10**, at 40 and 48 characters. Files: `packages/receipt-renderer/tests/golden/{ns,nr,cr,ts,ps}-{40,48}.txt`. The inputs are computed with the tax engine, and the totals equal the spec: 6,340 / 814.58; −36,139.50 / −5,512.81; 880,000 / 134,237.29.
- [x] **Signature lines are omitted for TS/TR/PS.** Tested.

## Decisions

- **Spec examples with arithmetic mistakes:**
  - PS prints "30.00x 5500.00 16500.00B", but 30 × 5,500 = 165,000, which is what makes the 880,000 total. The golden file shows 165000.00.
  - TS prints CASH 6340.00 under a 1,300.00 total. The golden file shows 1300.00.
- **Quantities** print with 2 decimals, or with 3 when they have a third decimal or are below 1. This reproduces "0.200", "5.354", "1.00" and "65.00" from the spec.
- **Dates** print as d/M/yyyy and HH:mm:ss in Kigali time, as in the spec ("25/5/2012").
- **A "CIS VERSION:" line** is in the CIS block: AGENTS §5.15 requires the version on receipts, and the issue lists it.
- **`ReceiptPreview` takes the rendered text**, not the `ReceiptInput`. The renderer depends on `@cmsr/shared`, so the reverse import would be a dependency cycle. The text is also what is printed and journaled.
- **Training refund (TR)** needs no original receipt number.

## Tests

- 36 renderer tests:
  - 10 golden files
  - totals and the SDC block on NS
  - negative amounts on NR
  - titles twice and the warning on C/T/P
  - no signature or QR on T/P
  - tax-label rules
  - client fields
  - a 99,999,999,999.99 total that fits on the line
  - wrapping
  - double-emphasis blocks
  - missing-field errors
- 2 `ReceiptPreview` tests

## Migrations / env

None.
