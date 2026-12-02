# CMSR-36 Categories, price groups, barcode lookup

## What was built

**Backend**
- Migration `20261201080000_categories`:
  - `Category` (per company, self-relation `parentId`, `active`)
  - unique sibling names ignoring case (raw index)
  - CHECK "not its own parent"
  - no-DELETE trigger
  - `Item.categoryId` foreign key. Existing values were cleared first: the column pointed at no table.
- `modules/categories`:
  - `GET /categories` (tree, `includeInactive`; item readers incl. Auditor)
  - `POST /categories`, `PUT /categories/:id` (rename/move), `PATCH /categories/:id/active` (items.manage, audited)
  - Writes hold a per-company advisory lock. A move under itself or a descendant answers **409 CATEGORY_CYCLE**.
  - A category with active subcategories cannot be deactivated (409).
- Items: `categoryId` must be an active category of the caller's company (422 `CATEGORY_INVALID` / `CATEGORY_INACTIVE`). An item already filed in a now-inactive category may keep it.
- `packages/shared/pricing.ts`: `resolvePrice(item, priceGroup?)` returns priceL{n} when set and > 0, else defaultPrice (decimal.js, 2 dp). `appliedPriceGroup` says which one was used.
- `GET /items/lookup?barcode=&priceGroup=` (sales.create or items.manage): one probe on the unique `(companyId, barcode)` index. Returns `{ item, price, priceGroup, availableQty: null }`. 404 for an unknown barcode, 422 `ITEM_INACTIVE` for a deactivated item.

**Shared / front end**
- `useBarcodeLookup({ api, priceGroup })` in `@cmsr/shared/react`. Its states are idle / loading / found / not-found / inactive / error; a newer scan wins over a slower one.
- Catalogue > Categories: a tree with add and add-subcategory, rename/move (dialog with a parent select), **drag a category onto another (or onto the top-level drop zone) to move it**, deactivate/activate, and a show-inactive toggle. Also a new sidebar entry.
- Item form: a category select. Items list: a category filter.

## Acceptance criteria
- [x] **Barcode lookup < 200 ms**: `items.lookup.test.ts` seeds 50 000 items and asserts p95 < 200 ms over 50 random lookups (HTTP, through Supertest).
- [x] **Customer with price group 2 gets priceL2**: lookup with `priceGroup=2` returns priceL2. With no group, or an empty or 0 level, it returns defaultPrice. Unit tests in `pricing.test.ts`.
- [~] **Categories usable as filters in item list and sales reports**: the item list filter (API `categoryId` plus UI) is done and tested. Sales reports do not exist yet: the report steps should filter by `Item.categoryId`.

Other tests: cycle prevention (self and A→B→C→A), sibling name uniqueness, deactivation rules, tenant isolation, items.manage for writes, the no-delete trigger, and the hook's not-found / inactive states.

## Migrations
- `20261201080000_categories`. Applied to `erp_cmsr` (dev).

## New env variables
None.

## Screenshots
The Categories tree (Drinks › Sodas, created in the dev DB during the check) and the items list with the category filter. Add them to the PR.

## Decisions / left out
- **Customer price group**: no Customer model yet (step 23). The lookup takes an explicit `priceGroup` until then; step 23 should read `Customer.priceGroup` from `customerId`.
- `availableQty` is null until the stock ledger (step 21).
- Categories are per company. That fits the multi-tenant rule; the issue's model had no companyId.
