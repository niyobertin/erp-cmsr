# CMSR-57 Tax engine package

Step 25 · RRA #45, #47. Depends on step 01 and step 06 (TaxRate); both are present.

## What was built

`packages/tax-engine` is a pure TypeScript calculator: no Express, no Prisma, no I/O.

- It uses decimal.js only, through its own clone set to `ROUND_HALF_UP` (precision 40), so global Decimal settings elsewhere cannot change its results. Negative amounts round away from zero, so refunds mirror sales exactly.
- Inputs accept numbers, strings, decimal.js or Prisma `Decimal` values (anything with `toString()`).
- Exports:
  - `round2` and `taxFromInclusive(amount, rate)`
  - `computeLine(input, rates)` and `computeTotals(lines, rates)`, with the description's interfaces (`TaxLineInput`, `TaxLineResult`, `TaxTotals` with `taxblAmtA..D`, `taxRtA..D`, `taxAmtA..D`, `totTaxblAmt`, `totTaxAmt`, `totAmt`)
  - `calculate(lines, rates)` (the AGENTS §7 name)
  - `toVsdcNumbers(totals)` (alias `toVsdcTotals`) and `toVsdcNumber`
  - `TaxEngineError` with a code: `QTY_INVALID`, `PRICE_INVALID`, `DISCOUNT_INVALID`, `TAX_TYPE_UNKNOWN`, `TAX_RATE_MISSING`, `NUMBER_INVALID`
- **Formulas:**
  - supply = qty × price
  - discount = round2(supply × rate / 100)
  - taxable = supply − discount
  - tax = round2(taxable × rate / (100 + rate))
  - total = taxable (prices include VAT)
- **Label tax** is computed on the label total, not as the sum of rounded line taxes. Example: 5,040 + 300 → 814.58, not 768.81 + 45.76 = 814.57.
- **Rates:** a rate is required for every label a line uses. Unused labels take their rate when one is given, otherwise 0.
- **Replaced the step 21 helper:** `apps/api/src/modules/stock/stock.tax.ts` now only loads rates from `TaxRate`. `stockLedger.service` computes line and header tax with `computeLine` / `computeTotals`.

## Acceptance criteria

- [x] **All golden tests pass; decimal.js only, never floats.**
  - 5,340.00 → 814.58
  - 300.00 → 45.76
  - 880,000.00 → 134,237.29
  - −36,139.50 → −5,512.81
  - A-EX 1,000.00 → 0.00
  - 33,600 × 0.200 with −25 % → 5,040.00, part of the 5,340 B total
- [x] **The same functions serve the POS preview, invoice save and reports.** The stock ledger uses them now; sales (step 33), the POS (step 34) and reports will import `@cmsr/tax-engine`.

## Decisions

- **`supplyAmt` is rounded to 2 decimals** (qty can have 3 decimals). The VSDC takes 2-decimal amounts, and the stock ledger already did this.
- **New dev dependency:** `@vitest/coverage-v8@2.1.9`, matching the repo's vitest 2.1, to enforce the 100 % coverage the step requires. `decimal.js` (already used by `@cmsr/shared`) is now a direct dependency of the package. The package's `test` script runs with coverage, and its thresholds are all 100 %.

## Tests

29 tests, at 100 % statements, branches, functions and lines:
- the golden rows
- the discount case
- a mixed A + B + D basket
- unused labels
- x.xx5 rounding edges, half-up, including negative amounts
- a property test over 500 random baskets: totAmt = Σ line totals and totTaxAmt = Σ label taxes
- every validation error
- Prisma-like decimal inputs
- `toVsdcNumbers` against the saveSales sample (250,000 → 38,135.59)

API stock tests (17) still pass after the switch.

## Migrations / env

None.
