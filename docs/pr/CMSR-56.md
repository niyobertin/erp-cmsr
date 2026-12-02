# CMSR-56 Lock approved invoices

Step 30 · RRA #28 · Test T14. Built right after step 33, as the agent prompt recommends: its migration (`20261201180000_lock_approved_invoices`) runs after the sales tables exist.

## What was built

1. **API layer:** no PUT, PATCH or DELETE route exists for `SalesInvoice`, `SalesInvoiceLine`, `InvoicePayment`, `InvoiceSignature` or `ElectronicJournal`. A test walks the router stack (`listRoutes`) and fails if one appears; requests with those methods answer 404.
2. **DB triggers:**
   - **`block_approved_invoice_update`**: the issue's trigger, made **stricter**. Once APPROVED, the **only** change allowed is APPROVED → REFUNDED with `refundedAt` / `refundReasonCd`. Any other column change (customer name, payment type…) is refused, not only `status`, `totAmt` and `invcNo`. REFUNDED is final.
   - `block_approved_invoice_delete` on the header.
   - `block_approved_invoice_line_change`: lines of an approved invoice can change **only `refundedQty`** (step 36) and cannot be deleted.
   - `block_approved_invoice_payment_change`: payments of an approved invoice cannot be changed or deleted.
   - Unsigned invoices (PENDING_SIGNATURE, FAILED) stay changeable, because the sale flow needs that.
3. **DB role:** `REVOKE DELETE` on SalesInvoice, SalesInvoiceLine, InvoicePayment, InvoiceSignature, ElectronicJournal and AuditLog **where `app_role` exists**. This deployment has no such role, so the triggers above are the protection.
4. **errorHandler:** the trigger messages map to **409 `INVOICE_LOCKED`** ("A signed invoice cannot be changed or deleted. Use a refund or a copy."). The other fiscal append-only tables (signatures, journal) map to 409 `RECORD_LOCKED`. Neither ever becomes a 500.
5. **Status rule helper** `invoiceStatus.ts`: `canChangeInvoiceStatus` / `assertInvoiceStatusChange`. Only APPROVED → REFUNDED is allowed after approval; step 36 uses it.
6. **UI:** the *Sales › Invoices* detail is read-only. Its only actions are Refund, Copy and Print copy, shown disabled until steps 36, 37 and 35.

## Acceptance criteria (T14)

- [x] **Editing an approved receipt fails at the API (404/405) and at DB level (exception).** Both are tested.
- [x] **Status may only move APPROVED → REFUNDED.** Tested at the DB level and in the helper.

## Decisions

- **The header trigger is stricter than the issue's SQL,** which would have allowed changing e.g. the buyer name on a signed invoice. RRA #28 requires signed invoices to be immutable, so the stricter rule is the compliant one.
- **Payments got their own trigger:** the issue lists `InvoicePayment` among the protected entities in the API layer only.

## Tests

`invoiceLock.test.ts` (8):
- no mutating routes, and PUT / PATCH / DELETE answer 404/405
- header changes refused (`totAmt`, `invcNo`, `custName`, status FAILED) and DELETE refused
- APPROVED → REFUNDED allowed, nothing after it
- lines locked except `refundedQty`, and payments locked
- unsigned invoices stay changeable
- the status helper
- the error mapping

The full sale flow (`sales.test.ts`) passes with the triggers in place.

## Migrations / env

- `20261201180000_lock_approved_invoices`, applied to `erp_cmsr`.
- No new env variables.
