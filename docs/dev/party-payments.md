# Customer receipts and supplier payments (CMSR-70, step 44)

## API
- `POST /api/v1/payments` (header `Idempotency-Key`): `{ partyType, partyId, methodCd, bankAccountId?, amount, paidAt?, reference?, allocations: [{ documentId, amount }] }`.
  Customers need `sales.create`, suppliers `purchases.manage` (checked per party type). Credit (`02`) is not a way to pay.
- `GET /payments?partyType=&partyId=&from=&to=`, `GET /payments/:id`, `GET /payments/open-documents?partyType=&partyId=` (what can be allocated, oldest first, plus credit already held).
- `GET /payments/:id/receipt.pdf`: a **non-fiscal** "PAYMENT RECEIPT" for money received from a customer. It says it is not a tax receipt; no VSDC call, no fiscal counter.
- `/bank-accounts` (GET, POST, PUT, `PATCH /:id/active`): `accounting.manage` to write. Accounts are deactivated, never deleted.

## Rules
- One transaction: the documents are locked, each allocation must be within the document's `openBalance` (`ALLOCATION_EXCEEDS_BALANCE`), the allocations within the payment (`ALLOCATIONS_EXCEED_PAYMENT`), a document once per payment. The open balances go down by the allocations.
- What is not allocated is kept in `PartyCredit` (customer credit / supplier advance). Applying that credit to later invoices is not part of this step.
- Customer documents are credit invoices (`SalesInvoice.openBalance`, CMSR-55; the only column the lock trigger lets change). Supplier documents are credit purchases (`Purchase.openBalance`, new here: set when a purchase is paid with type `02`, reduced by payments).
- Receipt numbers (`paymentNo`) are per branch and gap-free. Payments are history: a trigger blocks UPDATE and DELETE.
- Every payment is audited (`CREATE PartyPayment`); a receipt download is audited as `EXPORT`.
- `accountingHook.postPayment` (Dr Cash/Bank Cr AR, or Dr AP Cr Cash/Bank) is a no-op until CMSR-71.

## Statement (CMSR-40)
The customer statement now has `PAYMENT` lines (the full amount received). A refund of a credit sale only cancels what is still owed after payments. An overpayment shows as a negative balance (the customer is in credit).

## Back office
- Customers › Statement › **Record payment** and Suppliers › **Record payment**: open documents with an allocate input each, "Allocate oldest first", the rest shown as customer credit / supplier advance. A customer payment downloads its receipt.
- Settings › **Bank accounts**.
