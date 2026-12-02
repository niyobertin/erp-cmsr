# CMSR-41 Suppliers and item mapping

Step 24. Depends on step 23 (TIN lookup endpoint) and step 17 (items); both are present.

## What was built

**API (`apps/api/src/modules/suppliers/`)**
- `Supplier` and `SupplierItemMap` models.
  - Suppliers are company data, with one supplier per TIN and company (partial unique index → 409 `SUPPLIER_TIN_TAKEN`).
  - The mapping table has an FK to `Item`.
- Supplier routes. Writes need `purchases.manage`; reads also accept `reports.all` and `audit.view`. Every change is audited.
  - `GET /suppliers?q=&active=&page=`: `q` matches the name (contains), or the start of the TIN or phone
  - `GET /suppliers/:id`
  - `POST /suppliers`, `PUT /suppliers/:id`
  - `PATCH /suppliers/:id/active` (suppliers are never deleted)
- Item-mapping routes:
  - `GET /suppliers/:id/item-maps`
  - `POST /suppliers/:id/item-maps`: creates the mapping, or replaces it if the code is already mapped. Added because the "Item mappings" tab needs a way to add a mapping; the prompt listed only GET and DELETE.
  - `DELETE /suppliers/:id/item-maps/:supplierItemCd`: mappings are working data, not fiscal records, so they can be removed.
- `suppliers.service.findOrCreateByTin(tx, { companyId, tin, name })` for the RRA purchase inbox (step 46).
  - It is idempotent and safe under parallel calls: `INSERT … ON CONFLICT DO NOTHING` on the partial unique index, then a read.
  - An existing supplier keeps its name.
- `itemMap.service`:
  - `resolve(tx, supplierId, supplierItemCd)` returns the mapped item id, or null.
  - `upsert(tx, …)` refuses items of another company (422 `ITEM_INVALID`).
  - `list(...)`.
- The TIN check reuses `GET /rra/taxpayers/:tin`. `purchases.manage` was added to `TAXPAYER_LOOKUP_PERMISSIONS` so buyers can call it.

**Back office**
- *Purchases › Suppliers*: list with search and a status filter, the number of mapped items, and deactivate/reactivate.
- Supplier drawer, with three tabs:
  - **Details**: TIN with "Check with RRA" (fills the name, and the address when it is empty), phone, email, address and payment terms
  - **Item mappings**: supplier item code + our item (picker, services included) + remove
  - **Statement**: placeholder until step 50
- The Purchases sidebar entry is now a group. Suppliers is its first page; purchases and imports come in steps 46–52.

## Acceptance criteria

- [x] **TIN lookup via `/customers/selectCustomer` fills the supplier name.** Checked in the browser against the mock VSDC (screenshot 01). An API test covers a stock keeper (`purchases.manage`) calling the lookup.
- [x] **A second purchase from the same supplier maps known items without manual work.** Test: `resolve()` returns null before the mapping and the item id after `upsert`. Re-mapping replaces it; removing it returns null again. Step 46 calls `resolve()` per purchase line.

## Decisions

- **The TIN is not re-checked with RRA on save** (unlike customers). It is a purchase-side record, and suppliers created from RRA purchases come with a TIN RRA already knows. The form still offers the check.
- **Removing a mapping is audited as `UPDATE`** with the reason "Mapping removed", because `AuditAction` has no `DELETE`.
- **Field lengths:** name 200, phone 20, email 100.

## Migrations

- `20261201130000_suppliers`: `Supplier` (CHECK on the TIN format and on payment terms ≥ 0, the partial unique index on `(companyId, tin)`) and `SupplierItemMap`. Applied to `erp_cmsr`.

## New env variables

None.

## Screenshots (`docs/pr/cmsr-41-screenshots/`)

1. `01-tin-check-fills-name.jpg`
2. `02-item-mapping.jpg`
3. `03-suppliers-list.jpg`

## Tests

- `suppliers.test.ts` (8): CRUD with audit; validation; duplicate TIN; permissions; tenant isolation; buyer TIN lookup; `findOrCreateByTin` idempotent, also with 3 parallel calls; mapping resolve after upsert, re-map and delete; item of another company refused.
- Navigation test for the new page.
- `docsCoverage` and `routeCoverage` pass.

## Left out

- Supplier statement: step 50 (CMSR-42).
- Purchase inbox that uses `findOrCreateByTin` and `resolve`: step 46 (CMSR-62).
