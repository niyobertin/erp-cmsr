# CMSR-69 Cash movements and split payments

Step 41 · Test T09 (split payments).

## What was built

**Split payments** (already supported by `InvoicePayment[]` in Tx A): one invoice can take several tenders (e.g. cash + mobile money), each with its own method and reference. CMSR-69 makes them reconcilable:
- The shift's tender table adds up sales and refunds per method, and only method `01` (cash) moves the expected drawer.
- Exact `saveSales` payments are still asserted in `sales/sales.test.ts`.

**Cash movements** (`/api/v1/cash/movements`, branch scoped, device initialized).
- `POST /cash/movements { type: IN|OUT, amount, reason, reference? }`:
  - Requires the device's OPEN shift; otherwise 409 `SHIFT_NOT_OPEN`.
  - The shift is locked `FOR UPDATE`, then the drawer is computed, so two withdrawals cannot both pass the check.
  - An OUT larger than the drawer (`expectedCash`) is refused with 422 `INSUFFICIENT_CASH` and the available amount.
  - Idempotency: movement creation is a normal POST with an audit entry; the UI disables the button while saving. Replaying a request creates a second movement, so the operator retries deliberately.
- `GET /cash/movements?shiftId=&page=&pageSize=` lists movements of the branch/shift, newest first.
- Permissions: reading with `cash.shift` / `cash.movement` / `accounting.manage` / `audit.view`; writing with `cash.movement`.
- Audit entry for every movement.

**Back office**: *Sales › Cash desk* — *Cash in* / *Cash out* buttons open an accessible dialog with amount, reason and reference, validated by the shared schema; the drawer each movement changes is shown in context. Movements appear under the current shift with a running total.

## Acceptance criteria

- [x] **Split payments are recorded per tender and reconciled.** Test: 1,500 cash + 500 mobile money; the shift reports both methods and only cash changes the drawer.
- [x] **A deposit adds to the drawer; a withdrawal subtracts.** Test: IN 2,000 and OUT 500 move expected cash 5,500 → 7,500 → 7,000.
- [x] **A withdrawal cannot overdraw the drawer.** Test: OUT 10,000 against 7,500 → 422 `INSUFFICIENT_CASH`.
- [x] **Movements need an open shift.** 409 `SHIFT_NOT_OPEN` (covered by the close/reopen flow).
- [x] **Audit and permissions.** StockKeeper 403; Auditor reads but cannot write; the movement list is branch/company scoped.
- [x] **UI** with loading, empty and error states; dialog fields have labels and errors; the amount uses `inputMode="decimal"`.

## Notes and out of scope

- Cash accounting entries (bank/cash accounts) begin with CMSR-71 (step 62).
- X/Z reports and the cash-count sheet per denomination are CMSR-76/77 (steps 55–56).

## Verification (12 Dec 2026)

- API: 67 files, 531 tests passed; lint and typecheck clean.
- Back office: 16 files, 57 tests passed; lint and typecheck clean.
- New tests: `api/src/modules/cash/cash.test.ts` (movements and reconciliation), `backoffice/src/features/cash/CashPage.test.tsx`.

## Base

Part of `integration/cmsr-remaining`; stacked on CMSR-63.
