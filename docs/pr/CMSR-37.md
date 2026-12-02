# CMSR-37 Bill of materials

## What was built

**Backend**
- Migration `20261201090000_item_components`: `ItemComponent(parentItemId, componentItemId, qty DECIMAL(13,3))`, PK on both ids, CHECK `qty > 0`, CHECK not self, FKs to Item.
- `GET /items/:id/components` and `GET /items/:id/bom-cost` (item readers): lines with qty, cost price and line cost, plus `unitCost` = Σ qty × component costPrice (decimal.js, rounded once at the end).
- `PUT /items/:id/components` (items.manage, audited as `ItemComponent`) **replaces the whole list in one transaction** under a per-company advisory lock. Rules:
  - the parent is not a service
  - components exist in the company, are not services, and are active unless already listed
  - qty > 0 with ≤ 3 decimals; no duplicates
  - no self-reference (409 `BOM_SELF_REFERENCE`)
  - **no cycles**: a DFS over the stored BOMs gives 409 `BOM_CYCLE`, and the message shows the path, e.g. `B → A → B`
- `item.composition.ts`: `/items/saveItemComposition` mapper and outbox enqueue, **only when `FEATURE_SEND_ITEM_COMPOSITION=true`** (false in `.env.example`, never on by default). It is queued after the item's latest saveItems (`dependsOn`). The file carries `TODO(CMSR-37, RRA confirmation): confirm payload with RRA`: spec v1.0.5 has no field table, so `itemCd / cpstItemCd / cpstQty / regr*` is an assumption.

**Back office**
- Item form > **Composition** tab (existing raw materials and finished products only):
  - component rows added with an item search that leaves out services, the item itself and items already listed
  - a quantity per unit with its unit, cost price, line cost, and the total unit cost
  - the server's errors (cycle path, service, inactive) are shown and the row is highlighted
  - saved on its own

## Acceptance criteria (BOM part)
- [x] **BOM editable per item; a component cannot be its own parent (no cycles)**: `bom.test.ts` rejects A → B → A, A → B → C → A and self-reference. Replace is atomic: a bad line leaves the old list unchanged, and `[]` clears it. The cost maths is checked (305.12495 → 305.12; 0.1×0.2 + 0.2×0.1 = 0.04 with no float error).
- [ ] Processing posts both movements and syncs stock master: **step 22** (out of scope).

## Migrations
- `20261201090000_item_components`. Applied to `erp_cmsr` (dev).

## New env variables
None (`FEATURE_SEND_ITEM_COMPOSITION` already existed).

## Screenshots
The Composition tab with one component row. Add it to the PR.
