# ERP-CMSR programming and configuration manual

For developers and the technician who configures the system. Version 1.0.0.

## 1. Architecture

```
 Browser (React back office, POS till)
        │  HTTPS, JSON (/api/v1), socket.io for live VSDC status
        ▼
 API (Express 5, TypeScript)  ──►  PostgreSQL (Prisma)  ◄──  Worker (outbox, syncs, backups, offline watch)
        │                                                          │
        └───────────────►  VSDC client ──► RRA VSDC (Tomcat WAR) ◄─┘
                                   Redis (queues, rate limits)
```

| Part | Where | Job |
|---|---|---|
| API | `api/src` | Routes under `/api/v1`: `modules/<name>/` holds routes, controller, service, schemas and tests |
| Worker | `api/src/worker` | Delivers the outbox to the VSDC, runs the RRA syncs, nightly backups, health checks and the 24-hour offline watch |
| VSDC client | `api/src/lib/vsdc` | The only code that talks to the VSDC: envelope, timeouts, retries, result-code mapping |
| Shared | `api/src/shared` | zod schemas, enums, permission names, date and money helpers used by API and back office |
| Tax engine | `api/src/tax-engine` | Pure tax calculator (labels A–D, half-up rounding) |
| Receipt renderer | `api/src/receipt-renderer` | Receipt text, ESC/POS, PDF (A4 and 80 mm), X/Z reports, QR payload |
| Back office | `backoffice/src` | React 18, Vite, TanStack Query, Tailwind |
| VSDC simulator | `api/src/vsdc-mock` | Stateful in-process imitation of the VSDC for development and the certification suite |

## 2. The rules that shape the code

1. Every receipt (NS, NR, CS, CR, TS, TR, PS) is **signed by the VSDC**. The signature, internal data, SDC id and counters on the receipt come from the VSDC's answer.
2. A signed invoice is **immutable** (database triggers). Corrections are refunds; reprints are copies.
3. **Two-transaction pattern**: (1) store the invoice as `PENDING_SIGNATURE`, (2) call the VSDC **outside any database transaction**, (3) store the answer and the receipt, the journal entry and the stock change together. A lost answer is recovered with the same invoice number.
4. All VSDC writes other than sales go through the **outbox** (`Outbox` table): written in the same transaction as the business change and delivered by the worker with retries.
5. Only `StockLedgerService.post()` changes stock; every movement carries its RRA movement number (`sarNo`).
6. Money uses `decimal.js` and `NUMERIC(18,2)` columns, never floating point.
7. Every mutation writes an audit entry; every route is protected by `requirePermission`; data is scoped to the user's branches.

## 3. Data model overview

| Area | Main tables |
|---|---|
| Organisation | `Company`, `Branch`, `Device`, `User`, `Role`, `Permission` |
| Catalogue | `Item`, `ItemClass`, `Category`, `CodeClass`, `Code` (RRA code lists), `TaxRate` |
| Sales | `SalesInvoice`, `SalesInvoiceLine`, `InvoicePayment`, `InvoiceSignature`, `RefundLog`, `ProformaMeta`, `SalesOrder` |
| Stock | `Warehouse`, `StockBalance`, `StockMovement`, `StockBatch`, `StockCount`, `StockTransfer` |
| Purchasing | `Purchase`, `RraIncomingPurchase`, `Supplier`, `SupplierItemMap`, `ImportItem` |
| Reporting | `ZReport`, `ElectronicJournal` (hash-chained) |
| Integration | `Outbox`, `SyncState` (the `lastReqDt` per sync kind), `Notice` |
| Operations | `BackupRun`, `AuditLog` |

The schema is in `api/prisma/schema.prisma`; migrations (including triggers) are hand-written SQL in `api/prisma/migrations`.

## 4. VSDC endpoints and field mapping

All calls are `POST` with a JSON body that contains `tin` and `bhfId`. Every answer is `{ resultCd, resultMsg, resultDt, data }`.

| Purpose | Path | Where used |
|---|---|---|
| Device initialization | `/initializer/selectInitInfo` | Settings > Devices |
| Code lists | `/code/selectCodes` | RRA data sync |
| Item classifications | `/itemClass/selectItemsClass` | RRA data sync |
| Taxpayer lookup | `/customers/selectCustomer` | Customer TIN check |
| Notices | `/notices/selectNotices` | Notices bell |
| Items save / restore | `/items/saveItems`, `/items/selectItems` | Items, outbox |
| Imports | `/imports/selectImportItems`, `/imports/updateImportItems` | Purchases > Imports |
| Sales (all labels) | `/trnsSales/saveSales` | Sales, refunds, copies, training, proforma |
| Purchases | `/trnsPurchase/selectTrnsPurchaseSales`, `/trnsPurchase/savePurchases` | Purchases |
| Stock | `/stock/saveStockItems`, `/stockMaster/saveStockMaster`, `/stock/selectStockItems` | Stock ledger via outbox |
| Backups of master data | `/branches/saveBrancheCustomers`, `/branches/saveBrancheUsers`, `/branches/saveBrancheInsurances` | Outbox |

Key field mappings for `saveSales`:

| VSDC field | Source |
|---|---|
| `invcNo` | `SalesInvoice.invcNo` (consecutive per device) |
| `orgInvcNo` | the original invoice's number for refunds (0 for sales) |
| `rcptTyCd` | `S` sale, `R` refund |
| `salesTyCd` | `N` normal, `C` copy, `T` training, `P` proforma |
| `taxblAmtA–D`, `taxRtA–D`, `taxAmtA–D` | the tax engine totals per label |
| `totAmt`, `totTaxblAmt`, `totTaxAmt` | invoice totals |
| `prcOrdCd` | the buyer's purchase code |
| `itemList[]` | one entry per line: `itemSeq`, `itemCd`, `qty`, `prc`, `dcRt`, `dcAmt`, `taxTyCd`, `taxblAmt`, `taxAmt`, `totAmt` |
| `receipt` | buyer TIN and mobile, report number (`rptNo`) |

Result codes and what the CIS does with them (`api/src/shared/src/vsdcResult.ts`): `000` success; `001` no new data (the request date is still updated); `881–883` purchase-code errors and `884` customer TIN (422 to the till); `891–899` request problems (retry); `901–903` device errors; `910–912` bug (no retry); `921/922` refused (failed, shown to a manager); `990–995` limits and duplicates (`994` on a retry counts as success when the stored document matches); `999` unknown (retry, then failed).

## 5. Counters, journal and signature

- **Counters**: each device keeps `lastSaleInvcNo` and the receipt counters per label. They start at 1, rise by 1, and a lost answer is recovered with the same number. The receipt prints `n/total LABEL` from the VSDC's answer.
- **Signature**: the VSDC returns `intrlData` and `rcptSign` (printed in four-character groups) and the SDC date and time. The QR payload is `date#time#SDC#receipt number#internal data#signature`.
- **Electronic journal**: the exact printed text is written in the same transaction as the receipt. Each entry stores `sha256(prevHash + text)`, and database triggers forbid updates and deletes. `GET /api/v1/audit/journal/verify?deviceId=…` recomputes the chain.
- **Reports**: X is computed on demand; Z is stored in `ZReport`, numbered per device, and sets the `rptNo` of the receipts that follow. One Z per business day; both count receipts by the time the VSDC signed them, so a receipt signed after a close goes into the next report.
- **Original receipt**: handed over once, by print or PDF download (`printedAt`); later ones are signed copies.

## 6. Configuration options

Environment variables are validated at start by `api/src/lib/config.ts` (zod); a missing or invalid value stops the server with a clear message. See the installation guide, section 4, for the list. Feature flags: `REQUIRE_OPEN_SHIFT`, `FEATURE_SEND_ITEM_COMPOSITION`. The VSDC mode (`mock`, `test`, `production`) is read only by the VSDC client factory.

Company settings (Settings > System): `requireClientMobile` (default on, RRA row 35), `receiptWidth`, `softwareVersion`, `defaultWarehouseId`, `maxLineDiscountPct`.

The RRA logo printed on invoices and thermal receipts is `api/assets/invoice/rra-ebm-logo.png` (8-bit grey or RGB PNG, not interlaced).

## 7. Development and tests

```bash
pnpm install
pnpm prisma:migrate && pnpm db:seed:demo   # demo data: development only
pnpm --filter @cmsr/api dev            # API
pnpm --filter @cmsr/api worker         # worker
pnpm --filter @cmsr/backoffice dev     # back office on :5173
pnpm lint && pnpm test                 # all tests
pnpm --filter @cmsr/api cert:run       # the 28 certification tests (T01–T28) against the simulator
pnpm --filter @cmsr/api cert:evidence  # evidence pack: summary.md, compliance-matrix.xls, zip
```

Every endpoint is documented in OpenAPI (`/api/docs`, JSON at `/api/docs/openapi.json`); a test fails if a route has no documentation or no permission check.
