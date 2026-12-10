# CMSR-51 fix: refund quantities

Fix for step 36 (normal refund NR) · RRA #9, #28, #56, #57 · Tests T12, T13.

## Problem

- After a normal refund, `refundedQty` was added to the **refund's own lines**, not the original sale's. The check "refund ≤ sold − already refunded" read the original's `refundedQty`, which never changed. So a sale could be refunded again and again.
- Two refunds of the same sale sent at the same time both read the old quantities without a lock, so both could pass.
- There were no NR tests.

## Fix

- Tx A locks the original invoice row (`FOR UPDATE`). It then counts the quantity already refunded from the refund documents that are signed or waiting for their signature, as training refunds already did. A FAILED refund releases its quantity.
- Tx B records `refundedQty` on the original sale's lines. That is the only field the approved-invoice trigger lets change.

## Tests (`refund.test.ts`)

- Partial NR: the exact `saveSales` fields (`rcptTyCd R`, `salesSttsCd 05`, `orgInvcNo`, refunded-quantity taxes).
- The receipt prints REFUND, `REF. NORMAL RECEIPT#: 1/1 NS`, and every amount with a minus sign. A refund log row and a 03 stock movement are written.
- Two refunds of 1 from a sale of 2 pass; a third is refused (422 `REFUND_EXCEEDS_AVAILABLE`). The original line shows `refundedQty` 2.
- Two concurrent refunds of the last unit: one 201, one 422.
- A refund refused by the VSDC releases the quantity.
- A cashier gets 403 (needs `sales.refund`).

## Verification

10 Dec 2026, mock VSDC, isolated test DB: API 61 files, 493 tests passed; lint and typecheck clean.

## Base

Stacked on `feature/CMSR-48-weighted-average-cost`.
