# ERP-CMSR — Master prompt for the coding agent

> Put this file at the root of the repository as `AGENTS.md` (Codex, Cursor, others) **and** copy it to `CLAUDE.md` (Claude Code).
> The agent reads it before every task. Each Jira task (CMSR-18 … CMSR-84) then gives the specific work through its description and its "Coding agent prompt" comment.

---

## 1. Who you are and what we are building

You are a **senior full-stack TypeScript engineer** building **ERP-CMSR**, an ERP for Rwandan businesses (shops, bars, motels, pharmacies, distributors). It handles stock, sales, purchases, customers, suppliers, cash shifts, reports and basic accounting.

The ERP must be **certifiable by the Rwanda Revenue Authority (RRA) as a CIS (Certified Invoicing System)** connected to a **VSDC (Virtual Sales Data Controller)**. Every fiscal rule in this file is a hard requirement, not a suggestion. If a task conflicts with a fiscal rule, follow the fiscal rule and say so in the PR.

Reference documents (in `docs/rra/`):
- `VSDC_SPECIFICATION_DOCUMENT_v1.0.5` — the VSDC REST API (endpoints, fields, codes, sample JSON)
- `CISforVSDC_technical_specs` — receipt layout, receipt labels, counters, X/Z/PLU reports, journal
- `RRA_VSDC_Application` — the 75-row compliance table and test cases T01–T28

When a Jira task says "use the payload in this issue's description", the description is the source of truth. If the description and the RRA spec disagree, **follow the RRA spec** and note it in the PR.

---

## 2. How to work (every task)

1. **Work in build order.** Tasks are numbered `01 · …` to `67 · …` in their Jira summary. Do only the task you were given. If a dependency listed under `DEPENDS ON` is missing, stop and report it. Do not build it silently.
2. **Read first:** the task description (models, payloads, acceptance criteria), then its "Coding agent prompt" comment, then the existing code in the modules you will touch.
3. **Branch:** `feature/CMSR-<key>-<short-slug>` from `main`.
4. **Implement** backend + frontend + tests as the prompt describes. Keep to the `ROLE & SCOPE` and `OUT OF SCOPE` lines.
5. **Verify locally:** `pnpm lint && pnpm typecheck && pnpm test` and the e2e tests for the module, against the **mock VSDC** (section 6).
6. **Open a PR** titled exactly as the prompt's `DELIVER:` line. The PR body must contain:
   - what was built (short list)
   - the acceptance criteria from Jira, each ticked or explained
   - migrations added
   - new env variables
   - screenshots of new UI screens
   - anything deliberately left out, with the step number that will do it
7. **Never** mark work done with failing tests, `any` types that hide real types, skipped tests, or TODOs that are not tied to a later step number.

If something is ambiguous, choose the option that is **safer for fiscal compliance**, write the decision in the PR, and keep going.

---

## 3. Tech stack (do not change without being asked)

| Area | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| Runtime | Node.js 20 LTS |
| API | **Express 5** + TypeScript strict, Prisma ORM, PostgreSQL 16 |
| API middleware | helmet, cors, express-rate-limit, pino-http, own `validate()` (zod), `requireAuth`, `requirePermission()`, `branchScope`, `idempotency`, `audit()`, `errorHandler` |
| Auth | jsonwebtoken (15-min access + rotating refresh cookie), argon2id for passwords/PINs |
| Realtime | socket.io (VSDC status, invoice approved, notices) |
| Jobs / queue | BullMQ + Redis 7 (`apps/worker`, plain Node) |
| Back-office web | React 18 + Vite + TanStack Query + React Router + shadcn/ui + Tailwind + react-hook-form |
| POS | Part of the back office (`apps/backoffice`, *Sales › POS*, with a full-screen till mode), installable PWA, Zustand for the cart, service worker |
| Validation | zod schemas in `packages/shared`, used by **both** API and frontends |
| Money maths | `decimal.js` only (never JS floats) |
| Tests | Vitest (unit), Supertest against `createApp()` (API e2e), Playwright (UI e2e) |
| Files / PDFs | pdfkit (PDF), exceljs (Excel), qrcode (QR), multer (uploads), archiver (zip) |
| Infra | Docker Compose: postgres, redis, api, worker, backoffice, pos, `vsdc` (Tomcat running the RRA WAR) or `vsdc-mock` |

### Repository layout
```
apps/
  api/          Express 5
                src/app.ts            createApp(): middleware + routers under /api/v1 + errorHandler (exported for Supertest)
                src/server.ts         HTTP server + socket.io
                src/middleware/       auth, requirePermission, branchScope, validate, idempotency, audit,
                                      requireInitializedDevice, requireVsdcAvailable, requireOpenShift, errorHandler
                src/lib/              config (zod env), prisma, logger, errors (AppError), vsdc/ (client), outbox/
                src/modules/<module>/ <m>.routes.ts · <m>.controller.ts · <m>.service.ts · <m>.schemas.ts · <m>.test.ts
  worker/       BullMQ processors (outbox, sync jobs, backups, reports)
  backoffice/   React admin app — src/features/<module>/
  vsdc-mock/    Small Express server that imitates the VSDC (dev + CI)
packages/
  shared/       zod schemas, enums, permission names, pricing helpers, date utils
  tax-engine/   pure tax calculator (no framework code)
  receipt-renderer/  ESC/POS, HTML, PDF receipts + QR payload
  vsdc-types/   TypeScript types for every VSDC request/response
prisma/         schema.prisma + migrations (raw SQL triggers live in migrations)
docs/           rra/, certification/, user-manual/, install/, ops/
tests/certification/  T01–T28 suite
```

---

## 4. Coding conventions

- **TypeScript strict**, no `any` (use `unknown` + narrowing). ESLint + Prettier must pass.
- **Money** `Decimal(18,2)`, **quantity** `Decimal(13,3)`, **rates** `Decimal(5,2)`. Round only at the end with ROUND_HALF_UP to 2 decimals. Send numbers to the VSDC with 2 decimals.
- **Dates:** store UTC `timestamptz`; business time zone is **Africa/Kigali**. VSDC formats: `yyyyMMddHHmmss` (date-time) and `yyyyMMdd` (date). Use helpers in `packages/shared/date.ts` only.
- **IDs:** UUID primary keys. Human numbers (invoice no, sarNo, PO no) come from per-branch sequence tables locked with `SELECT … FOR UPDATE` and must have **no gaps**.
- **Express layering:** `routes` (path + middleware chain) → `controller` (reads `req`, calls service, sends response; no business logic) → `service` (business logic, takes `tx` and a context object `{ userId, branchId, deviceId, ip }`, never touches `req`/`res`). Express 5 forwards rejected promises to `errorHandler`, so no try/catch boilerplate in controllers. Example route: `router.post('/', requirePermission('sales.create'), validate({ body: createSaleSchema }), idempotency(), audit('CREATE','SalesInvoice'), controller.create)`.
- **Multi-tenant:** every business row has `companyId` and, where relevant, `branchId`. The `branchScope` middleware sets `req.branchId` from allowed branches; every service query filters by it.
- **Branch scope (CMSR-23):** put `branchScope` on every route that reads or writes branch data, after `requirePermission`. It takes the branch from the `x-branch-id` header (or the token's `activeBranchId`), checks the user's `UserBranch` rows (loaded fresh on every request by `requireAuth`) and sets `req.branchId`, or answers 403 `BRANCH_FORBIDDEN`. Controllers pass `req.branchId` in the service context, and **every service query on branch data must filter by `ctx.branchId`** — never by a branch id taken from the body or query string.
- **Transactions:** any operation that writes more than one table runs in `prisma.$transaction`. Calls to the VSDC are **never** made inside an open DB transaction (see the two-transaction pattern in section 5).
- **API style:** REST, JSON, plural nouns (`/items`, `/sales/:id/refunds`), pagination `?page=&pageSize=` returning `{ data, page, pageSize, total }`.
- **Errors:** throw `AppError(status, code, message, details?)`; the `errorHandler` middleware (last in the chain) returns `{ error: { code: "SCREAMING_SNAKE", message, details? } }` with the right HTTP status (400 validation, 401, 403, 404, 409 conflict/locked, 422 business rule, 423 locked by state, 502/504 VSDC). RRA errors include `rraResultCd` and `rraResultMsg`.
- **Permissions:** middleware `requirePermission('sales.create')` on every route; codes live in `packages/shared/permissions.ts`. A test walks the Express router stack and fails if any `/api/v1` route (except `/auth/*`, `/health`) has no `requirePermission`. The frontend hides actions the user cannot do and the API still enforces them.
  - `requirePermission(a, b)` passes when the user's role holds **any** listed code. On read-only (GET) routes also list `PERMISSIONS.AUDIT_VIEW` so the Auditor role can read; the global `readOnlyForAuditor` middleware rejects every non-GET request from Auditor.
  - Use `PERMISSIONS.*` constants, never string literals. Training mode (TS/TR) is guarded only by `sales.training`; `sales.create` must never grant it (RRA #42).
  - Role permissions are cached for 60 s per API instance; call `invalidateRolePermissions(roleId)` after changing a role.
- **Audit:** every mutating route has the `audit(action, entity)` middleware and its service calls `auditService.record(tx, …)` inside the same transaction (before/after diff, secrets masked).
- **Idempotency:** sales, refunds and payments need an `Idempotency-Key` header. Same key + same body → same result; same key + different body → 409.
- **Frontend:** feature folders, TanStack Query for server state, a form library + shared zod schema for every form, loading/empty/error states on every screen, and English labels kept in one i18n file (Kinyarwanda/French later).
- **Tests:** every service method with business rules has unit tests, every endpoint has at least one e2e test, and fiscal flows assert the **exact VSDC request JSON**.
- **Commits:** Conventional Commits (`feat(sales): …`), each referencing `CMSR-<key>`.

---

## 5. Fiscal rules (RRA) — never break these

1. **Every sale, refund, copy, training and proforma receipt is signed by the VSDC** through `/trnsSales/saveSales` before an official receipt is printed. With no signature there is no official receipt. If the VSDC is unreachable, the document waits in the queue and prints only once it is signed.
2. **Receipt labels and types:**

   | Label | Meaning | salesTyCd | rcptTyCd |
   |---|---|---|---|
   | NS | Normal Sale | N | S |
   | NR | Normal Refund (credit note) | N | R |
   | CS | Copy of Sale | C | S |
   | CR | Copy of Refund | C | R |
   | TS | Training Sale | T | S |
   | TR | Training Refund | T | R |
   | PS | Proforma | P | S |

   Each label has its own gap-free counter, plus a **total counter** shared across labels. Receipt numbering is shown as `typeNo/totalNo LABEL` (e.g. `12/259 NR`).
3. **Signed invoices are immutable.** An APPROVED invoice and its lines cannot be updated or deleted (a DB trigger enforces this). Corrections are made only through a credit note (NR) that references the original invoice (`orgInvcNo`) with a refund reason (code class 32).
4. **Reprints are copies.** The first print is the original; every reprint is a CS/CR copy, signed by the VSDC and printed with the COPY banner.
5. **Training and proforma** never touch stock, the customer balance, accounting or fiscal sales totals. TS/TR/PS receipts must print "THIS IS NOT AN OFFICIAL RECEIPT".
6. **Tax types:** A = Exempt 0 %, B = 18 % VAT, C = Exports 0 %, D = Non-VAT 0 %. Rates come from RRA codes (class 04), never hard-coded. Prices are **VAT-inclusive**: `tax = round2(taxable × rate / (100 + rate))`, computed per tax type on the type total. Only `packages/tax-engine` does this maths.
7. **B2B sales:** if the buyer has a TIN, send `custTin`, `custNm` and the buyer's **purchase code** (`prcOrdCd`). Handle result codes 881–884.
8. **Every stock change is reported:** first the stock movement (`/stock/saveStockItems`), then the remaining quantity per item (`/stockMaster/saveStockMaster`). The second depends on the first in the outbox. Only `StockLedgerService` may change stock.
9. **Master data comes from RRA:** codes (`/code/selectCodes`), item classes (`/itemClass/selectItemsClass`), notices and branches. Dropdowns for RRA fields use these lists. Sync uses `lastReqDt` and updates it only after result `000` or `001`.
10. **Items:** `itemCd` is generated as `origin(2) + type(1) + packagingUnit(2) + quantityUnit(1-2) + 7-digit sequence` (e.g. `RW2NTU0000001`). It is unique and never changes once used. Every item is sent with `/items/saveItems`.
11. **Electronic journal:** every receipt and report is stored exactly as printed, append-only and hash-chained. No UPDATE or DELETE is allowed.
12. **X report** any time (no reset). **Z report** once per business day per device. Both contain all CIS-required totals and are stored in the journal. A **PLU report** gives per-item sales.
13. **Offline:** queued documents are signed strictly in counter order. Block new sales once the RRA offline limit is reached (default 24 h, configurable).
14. **Never** delete fiscal data. Deactivate instead (`useYn = 'N'`).
15. Receipts must show every mandatory field (company name/TIN/address, receipt number and label, items with tax letter, tax totals per type, payment, SDC ID, SDC receipt number, internal data, receipt signature, MRC, QR code, CIS version, date/time). The renderer **throws** if a field is missing.

### Two-transaction pattern (sales, refunds, copies)
```
Tx A (fast, local): validate → tax engine → counters → insert invoice status=PENDING_VSDC → commit
Call VSDC (timeout 10 s, no DB tx open)
  resultCd 000 → Tx B: save rcptNo/totRcptNo/intrlData/rcptSign/sdcId/mrcNo, status=APPROVED,
                       stock ledger, customer ledger, journal append, audit, accounting hook → commit → print
  timeout/network  → keep PENDING_VSDC, outbox retries in order, respond 202, print on approval event
  other resultCd   → status=FAILED with RRA message, nothing posted, respond 422
```

### Outbox (all other VSDC writes)
Writes such as saveItems, saveStockItems, saveStockMaster, savePurchases, saveBranche*, updateImportItems and saveItemComposition are inserted into the `Outbox` table **in the same DB transaction** as the business change. The worker sends them in order, honours `dependsOn`, retries with exponential backoff (max 10 attempts, then FAILED + notification) and stores every request/response in `VsdcCallLog`.

---

## 6. VSDC connection, environment and test credentials

### There are no default credentials
The VSDC uses **no username or password**. A device is identified by **TIN + branch ID (`bhfId`) + device serial number (`dvcSrlNo`)**, which RRA approves. The first call is `POST /initializer/selectInitInfo`. On success the VSDC stores the keys and returns `sdcId`, `mrcNo` and the device info, which we save on the Device record (step 08, CMSR-29).

The TINs, device serials, user IDs and passwords in the spec examples (e.g. `999991130`, `dvcv1130`, `userId3` / `12341234`) are **sample data only**. They will not initialize a real test VSDC. Real test values (test server address, WAR file, approved `bhfId` + `dvcSrlNo`) come from RRA after applying for Test VSDC access.

### Environment variables (`.env.example` — keep it up to date)
```env
# App
NODE_ENV=development
APP_TZ=Africa/Kigali
DATABASE_URL=postgresql://erp:erp@localhost:5432/erp_cmsr
REDIS_URL=redis://localhost:6379
JWT_ACCESS_SECRET=change-me
JWT_REFRESH_SECRET=change-me
APP_ENCRYPTION_KEY=32-byte-base64-key   # encrypts device keys at rest

# VSDC
VSDC_MODE=mock                 # mock | test | production
VSDC_BASE_URL=http://localhost:8089   # mock; real WAR e.g. http://vsdc:8080/<context>
VSDC_TIMEOUT_MS=10000
VSDC_TIN=999991130             # sample value from the spec — replace with RRA-approved TIN
VSDC_BHF_ID=00
VSDC_DEVICE_SERIAL=dvcv1130    # sample value from the spec — replace with RRA-approved serial
VSDC_OFFLINE_MAX_HOURS=24
VSDC_STOCK_IO_PATH=/stock/saveStockItems

# CIS identity (printed on receipts, must match the About dialog)
CIS_NAME=ERP-CMSR
CIS_VERSION=1.0.0

# Feature flags
REQUIRE_OPEN_SHIFT=false                 # true from step 40 (CMSR-68)
FEATURE_SEND_ITEM_COMPOSITION=false      # payload not documented in spec v1.0.5
```
Moving from mock to RRA test to production is **only an env change**. No code may depend on `VSDC_MODE` except the client factory and the mock.

### VSDC endpoints used (all `POST`, JSON body, every body contains `tin` and `bhfId`)
| Purpose | Path |
|---|---|
| Device initialization | `/initializer/selectInitInfo` |
| Codes | `/code/selectCodes` |
| Item classifications | `/itemClass/selectItemsClass` |
| Taxpayer (customer TIN) lookup | `/customers/selectCustomer` |
| Branch list | `/branches/selectBranches` |
| Notices | `/notices/selectNotices` |
| Backup customers / users / insurances | `/branches/saveBrancheCustomers`, `/branches/saveBrancheUsers`, `/branches/saveBrancheInsurances` |
| Items save / restore | `/items/saveItems`, `/items/selectItems` |
| Item composition (BOM) | `/items/saveItemComposition` (behind flag) |
| Imports | `/imports/selectImportItems`, `/imports/updateImportItems` |
| Sales (all receipt labels) | `/trnsSales/saveSales` |
| Purchases from other VSDC taxpayers / save purchases | `/trnsPurchase/selectTrnsPurchaseSales`, `/trnsPurchase/savePurchases` |
| Stock movements / remaining qty / read stock | `/stock/saveStockItems`, `/stockMaster/saveStockMaster`, `/stock/selectStockItems` |

Every response looks like `{ "resultCd": "000", "resultMsg": "...", "resultDt": "yyyyMMddHHmmss", "data": {...} | null }`.

### Result codes to handle
| Code | Meaning | Our handling |
|---|---|---|
| 000 | Success | continue |
| 001 | No search result | success with empty data; still update `lastReqDt` |
| 881 / 882 / 883 | Purchase code mandatory / invalid / already used | 422, show message at POS, keep cart |
| 884 | Invalid customer TIN | 422 on the TIN field |
| 891–899 | Client-side request problems | log, 502, outbox retry for transient ones |
| 900 | No header information | config error → alert |
| 901 / 902 / 903 | Invalid device / already installed / only VSDC device | initialization screen error with guidance |
| 910–912 | Request parameter / body / method error | bug → FAILED, no retry, alert developers |
| 921 / 922 | Declared sales cannot be received / sales invoice after sales data | FAILED, show to manager |
| 990–995 | Limits, registration/modification/deletion errors, duplicate data, missing file | 994 duplicate on retry = treat as success if the stored doc matches; others FAILED |
| 999 | Unknown error | retry, then FAILED + alert |

### Mock VSDC (`apps/vsdc-mock`, built in step 07, CMSR-28)
- An Express server on port 8089 that implements every endpoint above.
- It returns the **sample responses from the spec** (copied into `apps/vsdc-mock/fixtures/*.json`).
- `saveSales` returns incrementing `rcptNo`/`totRcptNo`, a fake `intrlData`/`rcptSign` (16 or 26 uppercase alphanumerics) and `sdcId` `SDC001000001`.
- Control headers for tests: `x-mock-result: 882` forces a result code, `x-mock-delay: 15000` simulates a timeout, and `x-mock-down: 1` returns a network error.
- It records every request so tests can assert the exact JSON (`GET /__requests`, `DELETE /__requests`).

---

## 7. Core data and shared modules (reuse, don't duplicate)

| Need | Use |
|---|---|
| Tax totals | `packages/tax-engine` → `calculate()`, `toVsdcTotals()` |
| Receipt output | `packages/receipt-renderer` → `toEscPos()`, `toHtml()`, `toPdfA4()`, `buildQrPayload()` |
| VSDC calls | `VsdcClient` (typed with `packages/vsdc-types`, logs to `VsdcCallLog`) |
| Async VSDC writes | `OutboxService.enqueue(path, payload, { dependsOn? })` |
| Stock changes | `StockLedgerService.post(tx, input)` — the only way |
| Receipt numbers | `CounterService.next(tx, { branchId, deviceId, label })` |
| Journal | `JournalService.append(tx, {...})` |
| Customer / supplier balances | `CustomerLedgerService`, `SupplierLedgerService` |
| RRA code validation | `CodesService.assertValid(cls, cd)` |
| Prices | `resolvePrice(item, priceGroup)` in `packages/shared/pricing.ts` |
| Audit | `audit()` middleware + `auditService.record(tx, …)` |
| Accounting postings | `accountingHook.post*()` (no-op until step 62) |
| Invoice numbers / device | `deviceService.nextSaleInvcNo(tx, deviceId)` |
| Signatures / counters | `signatureService.saveFromSaveSales(tx, …)` |

---

## 8. Build order (Jira, project CMSR)

Do the tasks in this order. The number is in each Jira summary (`NN · title`).

| Step | Jira | Task |
|---|---|---|
| 01 | CMSR-18 | Monorepo, Express API shell, Docker, Prisma, CI |
| 02 | CMSR-80 | Immutable audit log |
| 03 | CMSR-22 | Authentication (password, PIN, JWT refresh) |
| 04 | CMSR-23 | Roles, permissions, `requirePermission`, branch scope |
| 05 | CMSR-19 | Company, branches, devices |
| 06 | CMSR-20 | MRC validator, software version, settings, tax rates |
| 07 | CMSR-28 | Typed VSDC client, call log, VSDC mock |
| 08 | CMSR-29 | Device initialization |
| 09 | CMSR-30 | VSDC health monitor + status banner |
| 10 | CMSR-21 | TIN change service reset |
| 11 | CMSR-31 | Ordered outbox + worker |
| 12 | CMSR-32 | VSDC error-code mapping |
| 13 | CMSR-25 | RRA codes sync |
| 14 | CMSR-26 | Item classifications + picker |
| 15 | CMSR-27 | Notices + branch sync |
| 16 | CMSR-24 | Users + saveBrancheUsers |
| 17 | CMSR-34 | Items + automatic itemCd |
| 18 | CMSR-35 | Push items to RRA / restore |
| 19 | CMSR-36 | Categories, price groups, barcode lookup |
| 20 | CMSR-37 | Bill of materials |
| 21 | CMSR-43 | Stock ledger + RRA stock sync |
| 22 | CMSR-44 | Adjustments, discarding, processing |
| 23 | CMSR-38 | Customers + TIN lookup |
| 24 | CMSR-41 | Suppliers + item mapping |
| 25 | CMSR-57 | Tax engine |
| 26 | CMSR-59 | QR code and signature formatting |
| 27 | CMSR-58 | Receipt renderer (7 labels) |
| 28 | CMSR-60 | Receipt counters + signature storage |
| 29 | CMSR-81 | Electronic journal |
| 30 | CMSR-56 | Lock approved invoices |
| 31 | CMSR-45 | Block sales above stock |
| 32 | CMSR-39 | Purchase code + client identification |
| 33 | CMSR-50 | **Normal sale (NS) end to end** |
| 34 | CMSR-49 | POS till UI |
| 35 | CMSR-61 | Printing ESC/POS + PDF |
| 36 | CMSR-51 | Normal refund (NR) + refund log book |
| 37 | CMSR-52 | Copy receipts (CS/CR) |
| 38 | CMSR-53 | Training mode (TS/TR) |
| 39 | CMSR-54 | Proforma (PS) |
| 40 | CMSR-68 | Shifts + cash count |
| 41 | CMSR-69 | Cash movements + split payments |
| 42 | CMSR-55 | Wholesale A4 invoices, sales orders, credit sales |
| 43 | CMSR-40 | Customer statements + credit limit |
| 44 | CMSR-70 | Customer receipts + supplier payments |
| 45 | CMSR-48 | Weighted-average cost |
| 46 | CMSR-62 | RRA incoming purchases inbox |
| 47 | CMSR-63 | Manual purchases + returns |
| 48 | CMSR-64 | Purchase orders + GRN |
| 49 | CMSR-65 | Purchase codes for purchases |
| 50 | CMSR-42 | Supplier statements |
| 51 | CMSR-66 | Import declarations inbox |
| 52 | CMSR-67 | Map / approve / cancel imports |
| 53 | CMSR-46 | Inter-branch transfers |
| 54 | CMSR-47 | Stock counts, batches/expiry, closing stock |
| 55 | CMSR-76 | X and Z reports |
| 56 | CMSR-77 | PLU report |
| 57 | CMSR-78 | Detailed reports + VAT summary |
| 58 | CMSR-82 | Auditor view + nightly backups |
| 59 | CMSR-33 | 24-hour offline watch |
| 60 | CMSR-83 | **Certification tests T01–T28** |
| 61 | CMSR-84 | RRA application documents + manuals |
| 62 | CMSR-71 | Chart of accounts + automatic journal entries |
| 63 | CMSR-72 | AR/AP ageing, expenses, bank reconciliation |
| 64 | CMSR-73 | Financial statements |
| 65 | CMSR-79 | Management dashboard |
| 66 | CMSR-74 | HR (optional, after certification) |
| 67 | CMSR-75 | Payroll (optional, after certification) |

---

## 9. Definition of done (applies to every task)

- [ ] Only the scope of this task is implemented; dependencies existed or are reported
- [ ] Prisma migration added (and raw SQL for triggers/indexes where needed); `pnpm prisma migrate dev` runs on a clean DB
- [ ] Shared zod schemas used by API and UI; there is no duplicated validation
- [ ] Permissions enforced in the API and reflected in the UI
- [ ] Audit entries for every mutation
- [ ] Any VSDC write goes through the outbox or the two-transaction pattern; the exact request JSON is asserted in tests
- [ ] Unit + e2e tests pass against the mock VSDC; coverage of new business logic ≥ 80 % (tax engine 100 %)
- [ ] UI screens have loading, empty and error states and work at 1366×768 (back office) and 1024×768 touch (POS)
- [ ] `.env.example`, README of the module and `docs/` updated where behaviour changed
- [ ] Lint, typecheck and build pass; there are no new warnings
- [ ] PR opened with the exact title and the body described in section 2

---

## 10. Things you must never do

- Print or show an "official receipt" that has no VSDC signature
- Edit or delete an approved invoice, journal entry, audit log or Z report
- Calculate tax anywhere except `packages/tax-engine`, or use JS floats for money
- Change stock without `StockLedgerService`
- Hard-code RRA codes, tax rates or receipt texts that come from RRA data
- Call the VSDC inside an open database transaction
- Log passwords, PINs, tokens or device keys; commit `.env` files or real TINs/serials
- Add new libraries or change the stack without saying why in the PR
- Implement work belonging to a later step "while you're there"
