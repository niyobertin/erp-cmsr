# Supplier statements (CMSR-42, step 50)

- `GET /api/v1/suppliers/:id/statement?from=&to=` and `/statement.pdf` (purchases.manage, reports.all or audit.view; the PDF export is audited as `EXPORT Supplier`).
- `GET /api/v1/suppliers/:id/balance`: `owed` (Σ open balances of approved credit purchases), `advance` (supplier payments not allocated), `balance = owed − advance`.
- Only documents of the caller's **branches** are counted.

## Lines
- `PURCHASE`: an approved purchase paid with type `02` (credit): increases what we owe.
- `RETURN`: a return of a credit purchase: reduces it, but only by what is still owed on that purchase. Creating the return also reduces `Purchase.openBalance` by the same amount, so the statement and the balance agree.
- `PAYMENT`: a supplier payment (CMSR-70) for its full amount; the part not allocated to a purchase is an advance, so the balance can go negative.
- Purchases paid at once (cash, mobile money…) never appear: they created no payable.

## One source of truth
`purchases/ap.service.ts` (`openPurchases`, `supplierAdvance`, `supplierBalance`) is the only reader of what we owe suppliers. The statement's closing balance equals `supplierBalance`, and the AP ageing report (CMSR-72) must read the same functions so the two always match. Advances are read from the supplier payments' unallocated amounts; applying an advance to later purchases is not built yet.

## Back office
Suppliers › open a supplier › **Statement** tab (replaces the placeholder): balance card, period, running-balance table, **Download PDF** and **Record payment**.
