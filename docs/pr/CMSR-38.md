# CMSR-38 Customers with RRA TIN lookup

Step 23 · RRA #62 · Test T05. Depends on step 07 (VSDC client), step 11 (outbox) and step 04 (permissions); all three are present.

## What was built

**API (`apps/api/src/modules/customers/`)**
- `Customer` model and `CustomerSequence`. `custNo` is a 9-digit number per company (`000000001`, …), taken from a sequence row locked with `SELECT … FOR UPDATE`, so there are no gaps.
- `GET /api/v1/rra/taxpayers/:tin` (`sales.create` or `items.manage`) calls `/customers/selectCustomer { custmTin }` through the company's initialized device (the active branch's device first) and returns `{ tin, name, status, province, district, sector, location }`.
  - RRA answers `001`, or no row matches → **404 `TAXPAYER_NOT_FOUND`**
  - Status `D` (or any status other than `A`) → **422 `TAXPAYER_DISCARDED`**, with the taxpayer in `details`
  - Any other result code → mapped by `vsdcResultError` (for example 884)
  - VSDC does not answer → 503 `VSDC_UNAVAILABLE`
  - No initialized device → 423 `DEVICE_NOT_INITIALIZED`
- Routes. All are audited; mutations also write an `auditService.record` entry in the same transaction.
  - `GET /customers?q=&isBusiness=&active=&page=&pageSize=`: `q` matches the name (contains), or the start of the TIN, mobile number or custNo
  - `GET /customers/:id`
  - `POST /customers` (`sales.create`)
  - `PUT /customers/:id` (`sales.create`; custNo is read-only → 409 `CUSTOMER_NO_READ_ONLY`)
  - `PATCH /customers/:id/active` (`settings.manage`)
  - Reads are also open to `reports.all` and `audit.view`.
- Shared zod schemas (`packages/shared/src/customers.ts`) used by the API, the back office and the POS:
  - `tin` is optional and must be 9 digits; `isBusiness` requires a TIN
  - `mobile` must match `^07\d{8}$`
  - `priceGroup` 1–5; `creditLimit` ≥ 0 (2 decimals); `paymentTermDays` ≥ 0
  - DB CHECK constraints back these rules up
- One customer per TIN in each company: a partial unique index, answering 409 `CUSTOMER_TIN_TAKEN`.
- **Backup to RRA:** `/branches/saveBrancheCustomers` is queued in the outbox inside the same transaction as each create, update and (de)activation. The mapping is in `customers.sync.ts` and follows the spec field order.
  - `markCustomerSent` sets `syncStatus` to `SENT`; `markCustomerFailed` sets `FAILED` with the VSDC error
  - Both handlers are registered in the worker and exported through `@cmsr/api/jobs`
- `GET /items/lookup` takes `customerId`: when given, the customer's `priceGroup` replaces the explicit `priceGroup`. An unknown customer or one from another company → 404 `CUSTOMER_NOT_FOUND`.
- `vsdc-types`: `SelectCustomer*` and `SaveBrancheCustomersBody` were rewritten to the real spec payloads (3.3.2.3 / 3.3.3.1).
- VSDC mock: `selectCustomer` now answers the fixture taxpayer whose TIN matches `custmTin`, and `001` for any other TIN. The fixture holds the spec sample taxpayers plus `100000003`, a discarded (`D`) taxpayer for demos.

**Back office**
- Customers page (`/customers`, sidebar entry):
  - Search, a business/individual filter and a status filter
  - RRA backup badge (Pending / Sent / Failed / No TIN, with the error in the tooltip) and pagination
  - Loading, empty and error states
- Customer drawer:
  - TIN field with **Check with RRA**. An active TIN fills the name and address and shows "Active at RRA"; a discarded or unknown TIN shows a red error.
  - Business toggle, mobile, email, address, price group, credit limit and payment terms
- API errors are shown on the right field.

**POS**
- `QuickCustomerModal` (exported, for step 34): search by TIN, mobile number or name (active customers only), "No customer (walk-in)", or a minimal inline create (TIN + Check with RRA, name, mobile).
- Touch-sized for 1024×768. The till placeholder has an "Add customer" button that opens it.

## Acceptance criteria (T05)

- [x] **A valid TIN auto-fills the name; a discarded (D) or unknown TIN shows an error.** Covered by the lookup endpoint tests (active / discarded / 001), the back-office drawer (screenshots 02 and 03) and the POS modal test. The API checks the TIN again on create and update, so an unchecked or discarded TIN can never be saved.
- [x] **Customer synced with 000.** E2E test: create a customer, run the outbox, and the fake VSDC receives the exact spec-sample body (with the device's `tin` / `bhfId`) → `000` → `syncStatus` SENT. Also checked by hand against the mock VSDC on the dev DB (screenshot 04).

## Decisions (fiscal safety first)

- **The TIN is checked on the server at save, not only in the form.** A failed check blocks the save (404 / 422). If the VSDC is unreachable, a customer *with* a TIN cannot be saved (503); a customer without a TIN can. This is stricter than the issue asks; it ensures every stored TIN is verified.
- **Customers without a TIN are not sent to RRA.** The spec marks `custTin` as required in `saveBrancheCustomers`. `syncStatus` is **nullable** (null = nothing to back up, shown as "No TIN"). The issue's model has a non-null `syncStatus` default `PENDING`; the default is still `PENDING`.
- **When a TIN is removed**, the old record is sent once more with `useYn = "N"` so RRA does not keep it active.
- **custNo is unique per company** (`@@unique([companyId, custNo])`), not globally as in the issue's model, because the issue asks for a per-company sequence. Multi-tenant rule, AGENTS §4.
- **Column lengths follow the spec:** name 60, address 300, email 50, mobile 20.
- **One device per company** (HQ first) sends customer backups, the same choice as items (CMSR-35). Customers are company data.
- **Without an initialized device**, the customer stays `PENDING` and nothing is queued (the same behaviour as items). A "resync" action is not part of this step.
- **`regrNm`/`regrId` and `modrNm`/`modrId`** are both set to the user making the change, as in the spec sample and in users (CMSR-24).

## Migrations

- `20261201120000_customers`: `Customer` (with CHECK constraints, the partial unique index on `(companyId, tin)`, and the FK to Company) and `CustomerSequence`. Applied to the dev DB `erp_cmsr`. The test DB applies it in global setup.

## New env variables

None.

## Screenshots (`docs/pr/cmsr-38-screenshots/`)

1. `01-customers-list.jpg`: list after creating a business customer (backup Pending)
2. `02-check-active-tin.jpg`: Check with RRA on an active TIN; name and address filled
3. `03-check-discarded-tin.jpg`: discarded TIN error
4. `04-customer-sent-000.jpg`: backup badge Sent after the outbox run against the mock (`000`)
5. `05-pos-quick-customer.jpg`: POS quick customer search at 1024×768

## Tests

- `apps/api/src/modules/customers/customers.test.ts` (25):
  - lookup: active / discarded / not found / 884 / VSDC down / no device / permission
  - validation table
  - create: custNo sequence, outbox row, audit, discarded/unknown refused, duplicate TIN
  - spec-sample payload (`toStrictEqual`) and end-to-end send with `000` → SENT
  - DEAD → FAILED; no device → PENDING
  - update: TIN re-check, custNo read-only, TIN removed → `useYn N`
  - deactivate: permission and `useYn N`
  - search and filters, tenant isolation
  - items lookup by customer price group
- `packages/shared/src/customers.test.ts` (15), `apps/pos/src/QuickCustomerModal.test.tsx` (3), `apps/backoffice/src/features/customers/taxpayerCheck.test.ts` (1), and a navigation test.
- `pnpm lint && pnpm typecheck` pass. `pnpm test`: every package passes. In the full api run, 2 tests that are known to be flaky under load failed: `itemClasses` p95 timing and the socket.io `vsdc.status` relay. Both pass when run alone, and other sessions have reported both before.

## Left out

- Credit limit enforcement and customer statements: step 43 (CMSR-40).
- Purchase code at sale for business customers: step 32 (CMSR-39).
- Using `QuickCustomerModal` in the real till cart: step 34 (CMSR-49).
- A mock-server unit test for the new `selectCustomer` filter: `apps/vsdc-mock` has only a placeholder test, and `server.ts` starts listening on import. Checked by hand with curl instead.

## Also in this change (requested in the session)

- Stock adjustment, processing and movement screens now show the stock type as words: `06` Incoming – Adjustment, `16` Outgoing – Adjustment, `15` Outgoing – Discarding, `05` Incoming – Processing, `14` Outgoing – Processing.
  - The words come from `STOCK_TYPE_LABELS` in `packages/shared/src/stock.ts` and `useStockTypeNames()` in `features/inventory/format.ts`
  - The RRA code is still in the tooltip
  - Other class-12 codes keep the RRA name
