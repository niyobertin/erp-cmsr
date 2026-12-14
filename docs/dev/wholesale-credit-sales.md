# Wholesale invoices, sales orders and credit sales (CMSR-55, step 42)

## Sales orders (`/api/v1/sales-orders`)
A customer's order: `DRAFT → CONFIRMED → INVOICED`, or `CANCELLED` from DRAFT or CONFIRMED.

- Not a fiscal document: no VSDC call, no receipt number, no journal entry.
- **Does not reserve stock.** Stock is checked and released only when the order is invoiced.
- `soNo` is per branch and gap-free (`SalesOrderSequence`, locked `FOR UPDATE`).
- Prices come from the customer's price group; a manager (`sales.discount.override`) can set another price or a bigger discount. The same rules as the till apply because an order is priced through the sale quote.
- `POST /:id/invoice` (needs `Idempotency-Key`) creates a normal sale (NS) through the sale service. The agreed prices are honoured. The order is locked and set to `INVOICED` in the sale's first transaction. If the VSDC refuses to sign, the order goes back to `CONFIRMED`.
- Only a DRAFT can be edited; an invoiced order cannot be edited, cancelled or invoiced again.

## Credit sales (payment method `02`)
- A sale pays the unpaid part with a payment line of method `02` (credit). The customer must be a **registered customer** (`CREDIT_CUSTOMER_REQUIRED` for a walk-in). Credit is refused on training and proforma documents (`CREDIT_NOT_ALLOWED`).
- The invoice gets `openBalance` (the credit amount) and `dueDate` (sale day + `Customer.paymentTermDays`).
- `pmtTyCd` sent to the VSDC: all on credit → `02`; credit plus cash → `03` (cash/credit); any other mix → the largest payment method.
- `openBalance` is the **only** column of an approved invoice that may change later: the lock trigger (CMSR-56) lets it change, nothing else. Customer receipts (CMSR-70) will reduce it. A refund (NR) of a credit sale reduces it by the refunded amount, up to the balance.
- `ar.service.openInvoices(customerId)` and `totalOpenBalance` are the single reader of receivables, for the credit limit (CMSR-40), receipts (CMSR-70) and the AR ageing report (CMSR-72).
- Not in this step: credit limit check (CMSR-40), receipts (CMSR-70), ageing (CMSR-72), GL posting (CMSR-71).

## A4 wholesale invoice
`GET /api/v1/sales/invoices/:id/receipt.pdf?format=A4` also shows the buyer's purchase code, the due date and the payment terms (credit invoices). `invoiceTextBlocks()` lists every text the invoice draws; `invoicePdf.wholesale.test.ts` checks that all mandatory receipt fields (RRA #18) are present. Paper formats are A4 and 80 mm: A5 was not part of the printing step (CMSR-61).

## Back office
- Sales › Sales orders: list, filters, new/edit order, confirm, cancel, **Create invoice** (payment panel with credit).
- Sales › New invoice: wholesale mode (customer required, live total with VAT, credit toggle, A4 download after signing).
- Sales › Invoices: filters **Credit only** and **Open balance**, and the **Balance owed** column.
- `POST /sales/quote` now prices a cart without payments (used by the two screens to get the total before the payment is chosen).
