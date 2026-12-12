# Cash shifts and the drawer (CMSR-68, CMSR-69)

One OPEN cash shift per branch device. Sales and refunds are linked to the shift at Tx A
(`SalesInvoice.shiftId`); manual deposits/withdrawals are `CashMovement` rows.

## Drawer formula

```
expectedCash = openingFloat
             + cashSales      (APPROVED NORMAL sale payments with methodCd 01)
             − cashRefunds    (APPROVED NORMAL refund payments with methodCd 01)
             + cashIn         (CashMovement IN)
             − cashOut        (CashMovement OUT)

variance = countedCash − expectedCash        (negative = short)
```

Only cash (`methodCd 01`) moves the drawer. Other tenders appear in the per-method table but not in
`expectedCash`. Training (`salesType TRAINING`) and proforma (`PROFORMA`) invoices are linked to the
shift but never counted; copy receipts are not `NORMAL`.

## Rules

- `POST /cash/shifts` locks the device row `FOR UPDATE`; the partial unique index
  `CashShift_one_open_per_device` backs it up in the database.
- `POST /cash/shifts/:id/close` locks the shift, recomputes the drawer and refuses while any invoice
  of the shift is `PENDING_SIGNATURE` (`SHIFT_HAS_PENDING_RECEIPTS`).
- `POST /cash/movements` needs an OPEN shift. An `OUT` above `expectedCash` is refused
  (`INSUFFICIENT_CASH`). The shift lock serialises concurrent withdrawals.
- Tx A takes `FOR SHARE` on the OPEN shift, so a close waits for an in-flight receipt instead of
  closing without it.
- `REQUIRE_OPEN_SHIFT=true` makes an OPEN shift mandatory for NS/NR (`423 SHIFT_REQUIRED`). With the
  flag off, invoices are still linked when a shift exists.

## Audit and isolation

Every open/close/movement writes an audit entry in the same transaction. All queries filter by
`companyId` and `branchId` from the request context, never from the body. Reading needs
`cash.shift`/`cash.movement`/`accounting.manage`/`audit.view`; writing needs `cash.shift` or
`cash.movement`. The Auditor role is read-only globally.

## Tests

- `api/src/modules/cash/cash.test.ts`: open/close, one-open rule, split tender, refund, movement
  limits, pending-receipt block, `REQUIRE_OPEN_SHIFT`, permissions and company isolation.
- `backoffice/src/features/cash/CashPage.test.tsx`: open/close/movement dialogs, validation, live
  variance and the read-only Auditor view.

X/Z reports (CMSR-76) will read the same shift totals.
