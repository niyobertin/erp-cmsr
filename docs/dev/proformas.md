# Proformas (CMSR-54)

Proformas are signed by the VSDC as PS (`salesTyCd: P`) before they can be downloaded or emailed. They do not collect payment or post stock, receivables, or accounting entries.

Open proformas can be converted to normal sales at current item prices. If any current line price or total differs from the signed PS, conversion returns `409 PROFORMA_PRICE_CHANGES` with the changed lines. The caller must display those changes and retry with `?confirmPriceChanges=true`; conversion then creates a fresh NS invoice and counter.

The validity date is a Kigali calendar date. Start the expiry process as a supervised long-running service:

```sh
pnpm --filter @cmsr/api worker:proforma-expiry
```

The worker performs an expiry pass at startup and then after each Kigali midnight. Expiry updates are audited. Keep the process under the deployment's normal restart/supervision policy.
