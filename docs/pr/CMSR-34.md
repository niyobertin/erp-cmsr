# CMSR-34 Items with automatic itemCd

Branch: `feature/CMSR-34-items-itemcd` (this folder is not a git repository yet, so no PR was opened; use this file as the PR body).

## What was built
- **Prisma:** the `Item`, `ItemSequence`, `ProductType` and `SyncStatus` models from the issue, plus `companyId` (tenant), `createdAt`/`updatedAt` and `firstSentAt` (see Decisions).
- **`itemCode.service.generate(tx, companyId, input)`:** builds prefix = origin + type digit (raw 1, finished 2, service 3) + packaging unit + quantity unit. It runs `INSERT … ON CONFLICT DO NOTHING`, then `SELECT … FOR UPDATE` on `ItemSequence`, adds 1 to `lastNo` and returns prefix + 7-digit number. The increment is in the same transaction as the item insert, so a failed create does not use up a number (no gaps).
- **API (`apps/api/src/modules/items`):**
  - `GET /items?q=&categoryId=&type=&active=&page=&pageSize=`: `q` searches name, itemCd and barcode
  - `GET /items/:id`
  - `GET /items/:id/stock`: returns `[]` until step 21
  - `POST /items`
  - `PUT /items/:id`
  - `PATCH /items/:id/active`
  - There is no DELETE route. Writes need `items.manage` and are audited (`audit()` middleware plus `auditService.record` in the same transaction). Reads are open to every role that sells, buys or moves stock, plus `reports.all` and the Auditor. All routes are documented in OpenAPI.
- **Server checks:** the item class must be active (step 14, `ITEM_CLASS_INVALID`). Origin (class 05), packaging unit (17), quantity unit (10) and tax type (04) are checked with `codes.assertValid` (`RRA_CODE_INVALID` with `details.field`).
- **Shared zod schema (`packages/shared/src/items.ts`):** used by the API and the form. It checks: tax type A–D, default price > 0, group prices ≥ 0, safety stock ≥ 0, money as decimal strings (no floats), and that services have no barcode, batch number, safety stock or expiry tracking. The repo keeps shared schemas flat in `src/`, so the file is not at `schemas/item.ts`.
- **Database guards (migration):**
  - a trigger rejects any change of `itemCd`
  - a trigger rejects any `DELETE`
  - CHECK constraints: `defaultPrice > 0`, `taxTyCd IN (A,B,C,D)`, a service cannot have `trackExpiry`
- **Back office, Catalogue > Items (`/catalogue/items`):**
  - List with search, type and status filters, and the columns itemCd, name (+ barcode), type, tax, price, RRA sync badge, status, plus edit and deactivate/activate actions. It has loading, empty and error states.
  - Form:
    - `ItemClassPicker`, which fills in the tax type from the class
    - product type radio
    - origin, packaging and quantity unit with `RraCodeSelect`
    - tax type, default price and L1–L5
    - barcode field: a scanner's Enter moves to the next field and does not submit
    - batch, safety stock, track expiry, insurance applicable
    - for a service, barcode, batch, safety stock and track expiry are hidden and cleared; the API rejects them (400)
  - Item details: a read-only dialog, opened from the eye button or by clicking the item name, open to every role that can read items. It shows the itemCd with a copy button, the class and RRA codes with their names, all prices, flags, dates and stock per branch (empty until step 21). Managers get an Edit button.
  - A new item shows "Generated when you save". After a create the dialog closes and a toast shows the new itemCd; when the item is opened again, the itemCd is read-only with a copy button. If an RRA list is empty, the form says which lists are missing and how to sync them. Once the item has been sent to RRA, type, origin and units are read-only, with a note.
- **Drawer for forms and detail views (whole back office):** a new `components/ui/Drawer.tsx` slides in from the right, with a fixed header, a scrolling body and buttons pinned at the bottom (`.drawer-footer`). The forms for items, users, company, branch, device and POS PIN, and the item details view, now use it. Confirmations (deactivate, sign out, reset password), the command palette and About stay as centered dialogs. The company, branch and device forms take a `stickyFooter` prop, so the setup wizard, which shows them inline, is unchanged.
- **Mock VSDC:** the `selectCodes` fixture now includes class 05 (countries: RW, BI, CD, KE, TZ, UG, AE, CN, IN, ZA). Without it, no item can be created against the mock.

## Acceptance criteria
- [x] A new finished RW/NT/U item gets `RW2NTU0000001`, and the next one `RW2NTU0000002`. Tested, and checked in the browser.
- [x] itemCd is read-only after creation. `POST` with an itemCd answers 400. `PUT` with a different itemCd answers 409 `ITEM_CODE_READ_ONLY`. A DB trigger blocks direct changes.
- [x] Two parallel creates never get the same code. Tested with 20 parallel creates on one prefix: codes 0000001–0000020, `lastNo` = 20.
- [x] Deactivate instead of delete: `PATCH /items/:id/active`. There is no DELETE route, and a DB trigger blocks deletes.
- [x] Immutability: once the item is sent to RRA, changing `itemTyCd`, `originCountry`, `pkgUnitCd` or `qtyUnitCd` answers 409 `ITEM_LOCKED` with `details.fields`.
- [x] Validation: zod (400) and RRA lists (422) are both tested.
- [x] T03 local part: local item registration with a generated code. Sending to RRA is step 18.

## Tests
- `apps/api/src/modules/items/items.test.ts`: 28 e2e tests. They cover the acceptance criteria, one sequence per prefix, no gaps after a failed create, numbering per company and tenant isolation (404), barcode conflict, search, filters and pagination, permissions (Cashier and Auditor read, write → 403; StockKeeper can write), the triggers, and deactivate/reactivate with audit.
- `packages/shared/src/items.test.ts`: prefix and code formatting, and schema rules.
- `apps/backoffice/src/components/shell/navigation.test.ts`: who sees Catalogue > Items.
- `apps/api/src/modules/rra/codes.test.ts` (CMSR-25) asserted the exact list of class-17 codes in the shared `Code` table. Seeding packaging unit `NT` for items broke it. It now compares only the codes it synced itself.

## Migrations
- `20261201060000_items_catalogue`:
  - renames the dashboard placeholder table `Item` → `BranchStockItem`; data is kept and the dashboard inventory card reads it until step 21
  - creates the enums `ProductType` and `SyncStatus` and the tables `Item` and `ItemSequence`
  - adds the triggers and CHECK constraints
- `prisma migrate diff` shows no drift for these models. The only differences are the earlier raw-SQL `ItemClass` indexes.
- Applied to the dev DB `erp_cmsr`. Its running `api` (tsx watch) had already reloaded the new dashboard code. The `erp_cmsr_rra_preview` DB is **not** migrated: api-3003 runs the old code without watch, and it would break the dashboard there. Migrate it and restart api-3003 together.

## New env variables
None. No new libraries.

## Screenshots
Checked at 1366×768 against `erp_cmsr` (backoffice 5173 → api 3000 → mock VSDC 8089):
1. Items list with RW2NTU0000001
2. New item form ("Generated when you save", RW pre-selected)
3. Saved item: read-only itemCd with copy button
4. Locked item after RRA: type, origin and units read-only

The image files are in the session notes folder `cmsr-34-screenshots/`. Attach them to the PR.

## Decisions (please review)
- **itemCd and barcode are unique per company, not across the whole database.** The issue model has `itemCd @unique` and `ItemSequence.prefix @id`. This database holds several companies (tenant isolation), and each RRA taxpayer has its own item list. A global sequence would give a new company `RW2NTU0000047` instead of `…0000001`. So the uniques are `(companyId, itemCd)` and `(companyId, barcode)`, and the sequence key is `(companyId, prefix)`.
- **`firstSentAt` column (added).** Any edit of an item that RRA already holds sets `syncStatus` back to `PENDING`, so step 18 sends it again. If the lock depended only on `syncStatus = SENT`, that edit would unlock the RRA keys. So the lock is `syncStatus = SENT OR firstSentAt IS NOT NULL`, and the first edit after SENT also fills `firstSentAt`. Step 18 should set `firstSentAt` when RRA first accepts the item.
- **"Used in a document"** cannot happen yet: no table has item lines. `isUsedInDocuments()` returns false. Steps 21, 33 and 47 add their checks there.
- **itemCd in PUT.** The issue lists itemCd among the fields that answer 409. `PUT` accepts an optional `itemCd` that must equal the current one; any other value answers 409 `ITEM_CODE_READ_ONLY`. `POST` rejects any itemCd (400), because the server generates it.
- **Locked fields** are `itemTyCd`, `originCountry`, `pkgUnitCd` and `qtyUnitCd` (with itemCd, as in the prompt). The item class, name, prices and tax type stay editable after RRA. If RRA treats a class or tax change as a new item, tell us and we will add those fields.
- **Reads** are allowed to `items.manage`, `sales.create`, `purchases.manage`, `imports.manage`, `stock.adjust`, `stock.transfer`, `reports.all` and `audit.view` (`ITEM_READ_PERMISSIONS` in shared). The POS needs the catalogue. Cost price is visible to all of these roles. Hiding it is not part of this step.
- **No branch scope on `/items`.** Items are company data. `GET /items/:id/stock` gets branch rows in step 21.
- **`costPrice`** can be sent (optional, default 0) but is not shown in the form, because weighted-average cost belongs to step 45.

## Left out (step that does it)
- Sending items to RRA (`/items/saveItems`), syncStatus SENT/FAILED, and `firstSentAt`: step 18 (CMSR-35)
- Categories, price-group lookup and barcode lookup at the POS: step 19 (CMSR-36)
- Stock per branch for `GET /items/:id/stock`: step 21 (CMSR-43)
