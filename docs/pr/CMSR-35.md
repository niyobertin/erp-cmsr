# CMSR-35 Item push and restore

## What was built

**Backend (`apps/api`)**
- `modules/items/item.vsdc-mapper.ts`: `toSaveItemsReq(item, actor)` with the exact mapping from the issue (enum → "1"/"2"/"3", booleans → Y/N, decimals → numbers with 2 decimals ROUND_HALF_UP, empty → null; `regr*`/`modr*` = acting user, like the spec sample). The reverse, `parseSelectedItem`, checks each selectItems row with zod and keeps money as decimal strings.
- `items.sync.ts`: every create, update and (de)activation queues `/items/saveItems` with `outbox.enqueue(tx, …)` **in the same transaction** (`sourceType: 'ITEM'`). It goes to one device per company: the head office first, then the oldest initialized device.
- `items.onSent.ts`: on SENT the item becomes SENT once no other message of the item is waiting, `firstSentAt` is set and the error is cleared. On DEAD it becomes **FAILED** with the last error (`[code] message`) in the new `Item.syncError`. The worker registers both (`registerOnSent` / new `registerOnDead`).
- `lib/outbox/outbox.processor.ts`: new `registerOnDead` hook. `markDead` now runs the handler in the same transaction as the DEAD update.
- `POST /items/:id/resync` (items.manage, audited): queues the current item again. 409 `ITEM_SYNC_QUEUED` while a message is waiting; 423 without a device.
- `POST /items/resync-failed` (items.manage, audited): queues every FAILED item again.
- `POST /items/restore-from-rra` (settings.manage, audited), in `items.restore.ts`:
  - calls selectItems with lastReqDt `20000101000000` (the VSDC call runs with no DB transaction open), then upserts by itemCd in one transaction
  - new items are created as SENT
  - items already in sync take every RRA field
  - items with unsent local changes keep them, except that **rraModYn = Y always takes RRA's itemClsCd**
  - `ItemSequence.lastNo = GREATEST(current, highest RRA sequence)` per prefix. Rows that cannot be stored are skipped but still reserve their number.
  - returns `{ created, updated, reclassified, skipped[] }`
- `packages/vsdc-types`: the saveItems / selectItems types were wrong (an `items[]` array with other fields). They now match spec 4.10/4.11. The mock fixture `selectItems.json` now returns the spec sample `itemList`.
- OpenAPI documented for all new routes.

**Back office**
- Items list: the RRA badge now reads Pending / Sent / Failed. Its tooltip on Failed shows RRA's error. Rows not yet SENT get a "Send to RRA again" action, and the page header has a bulk "Resend failed items" button. **Both ask for confirmation before queuing, and so does saving the item form.**
- Settings > RRA data: a "Restore items from RRA" card with a confirm dialog and a summary dialog (created / updated / classification taken from RRA / skipped with reasons).

## Acceptance criteria
- [x] **Every item reaches resultCd 000; failures visible with syncStatus = FAILED** (T03). `items.sync.test.ts`: create → one outbox row → worker → the fake VSDC receives tin/bhfId plus the payload → item SENT with firstSentAt. With result 910 → FAILED with `syncError` "[910] …"; resync → SENT.
- [x] **Restore on an empty install rebuilds the catalogue; rraModYn = Y takes RRA's classification** (T04). A new company restores 3 items (one skipped for dftPrc 0). The sent body is `{tin, bhfId, lastReqDt: "20000101000000"}`. The reclassified item has the RRA class. The **next generated code is max + 1** (`RW1NTU0000014` after RRA's highest, 13).
- [x] The mapper output equals the spec sample JSON (`toStrictEqual`).

## Migrations
- `20261201070000_item_rra_sync`: `Item.syncError VARCHAR(500)`. Applied to `erp_cmsr` (dev). **Not** applied to `erp_cmsr_rra_preview`.

## New env variables
None.

## Screenshots
Checked in the browser (dev API 3000 + back office 5173):
- the items list with Pending badges and the "Resend failed items" button
- the "Send this item to RRA again?" confirmation
- the RRA data page with the Restore card

Add the screenshots to the PR.

## Decisions (please review)
- **One device per company for items.** RRA keys items by TIN + itemCd (selectItems returns `regBhfId`), so one device is enough, and it keeps item messages in order.
- **No device yet → item stays PENDING with no outbox row.** "Send to RRA again" sends it after initialization. Nothing pushes existing items automatically when a device is initialized later.
- **Restore keeps unsent local edits** (safer than silently discarding them). They are listed as skipped with the reason "Local changes not yet accepted by RRA were kept".
- **Restored items are SENT** (RRA already holds them) and nothing is queued. `costPrice` = 0, `trackExpiry` = false and no category, because RRA does not hold them.
- **A restore barcode clash** with another local item skips the row rather than dropping the barcode.
- The restore is audited as one entry (counts), not one entry per item.
- **Every queue action asks first:** item create/save ("Create and send" / "Save and send"), "Send to RRA again", "Resend failed items" and the restore. Cancelling a save saves nothing, so an item is never saved without being queued (rule §5.10).

## Left out
- 994 "duplicate = success" handling in the outbox (CMSR-31 open point).
