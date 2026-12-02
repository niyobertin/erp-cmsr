# Training mode

Training sales and refunds are created through the separate POS route (`/sales/training`), which
requires `sales.training`. The normal sale screen and `/api/v1/sales/invoices` endpoint do not accept
training documents.

The API uses dedicated endpoints:

- `POST /api/v1/training/sales/invoices` creates a TS.
- `POST /api/v1/training/sales/invoices/:id/refund` creates a TR for an approved TS.
- `GET /api/v1/training/sales/invoices` lists training documents for the selected branch.

TS and TR documents are signed by `saveSales` with `salesTyCd: T` and retain their VSDC signature
and journal entry. Their receipts are marked `TRAINING MODE` and `THIS IS NOT AN OFFICIAL RECEIPT`,
without signature lines. They do not change stock, customer balances, accounting, or fiscal sales
totals. The dashboard's fiscal-sales filter excludes them; X/Z training counts belong to the
reporting step.

Cashiers exit training mode through its dedicated control. The POS asks for confirmation and clears
the separate training cart before returning to the normal till.
