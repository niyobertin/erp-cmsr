# Import declarations inbox (CMSR-66, step 51, RRA #66 #67, test T24)

- `POST /api/v1/rra/sync/imports` `{ lastReqDt? }` (imports.manage, audited as `UPDATE SyncState`): calls `/imports/selectImportItems` for the branch.
- `GET /api/v1/imports?status=&from=&to=&q=` and `GET /imports/:id` (imports.manage, purchases.manage, reports.all, audit.view). `rwfValue = fcurAmount × fcurRate`.
- The worker syncs every initialized branch device **hourly**.

## Request-date rule
The saved request date is `SyncState` `imports:<branchId>` and moves to the start time of every successful request (000 or 001). A manual `lastReqDt` (yyyyMMddHHmmss or yyyy-MM-dd) must be **later** than the saved one, otherwise `422 REQUEST_DATE_TOO_OLD` ("Request date must be later than <saved>") and RRA is not called. The very first sync (nothing saved) accepts any date. A later manual date makes RRA skip declarations in between: use it deliberately.

## Storage
One `ImportItem` per declared item, unique by company + task + declaration date + item sequence. A repeated sync updates the row (idempotent). Rows that do not fit the VSDC shape are skipped. **A status 3 (approved) or 4 (cancelled) set here is never overwritten by a sync, and neither are `mappedItemId` and `landedCost`**: mapping, approving and cancelling are CMSR-67 (step 52).

Status labels (code class 26): 1 Unsent, 2 Waiting, 3 Approved, 4 Cancelled.

## Back office
Purchases › **Imports**: table (declaration date and no., HS code, item, quantity, supplier, agent, foreign amount, RWF value, status), filters, and **Sync now** with an optional request date that shows the refusal message for an older date.
