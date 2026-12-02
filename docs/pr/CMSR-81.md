# CMSR-81 Electronic journal

Step 29 · RRA #44, CIS 7.14 · Test T19. Depends on step 27 (renderText) and step 04 (audit.view); both are present.

## What was built

**API (`apps/api/src/modules/journal/`)**
- **`ElectronicJournal`**: `id` BIGSERIAL, `deviceId` (FK), `invoiceId`, `label` (NS…PS, X, Z), `text`, `prevHash`, `hash`, `createdAt`.
  - Append-only: a `BEFORE UPDATE OR DELETE` trigger raises an error, and `REVOKE UPDATE, DELETE … FROM app_role` runs when that role exists.
  - CHECK constraints on the label and on the hash format.
- **`journal.service.append(tx, { deviceId, invoiceId?, label, text })`**:
  - Locks the device row `FOR UPDATE`, so the chain stays linear even for the first entry and with several tills.
  - `prevHash` = the last hash, or 64 × "0"; `hash = sha256(prevHash + text)` (`node:crypto`).
  - **It must be called inside the transaction that marks the document APPROVED** (documented in the file). If the journal write fails, the approval rolls back, so nothing prints.
- **`journal.service.verify(deviceId, range?)`** walks the chain in pages of 1,000 and returns `{ ok, checked, firstBrokenId, lastHash }`.
- **Routes** (`audit.view`; no mutating route exists):
  - `GET /audit/journal?deviceId=&from=&to=&label=&page=`: Kigali calendar days, newest first, with a short preview
  - `GET /audit/journal/:id`: the exact text
  - `GET /audit/journal/verify?deviceId=`
  - `GET /audit/journal/export?from=&to=&deviceId=`: a streamed `.zip` (archiver) with one `.txt` per entry plus `manifest.csv` (id, device, label, invoice, created, prevHash, hash). It is audited as `EXPORT`.
  - `GET /audit/journal/devices`: the company's initialized devices, for the filter
- **Tenant isolation:** another company's entries and devices answer 404.

**Back office**: *Reports › Electronic journal*
- A table filtered by device, label and date range. Rows show the printed time, label, device, a preview and the hash.
- **Verify chain** shows a green or red banner. When the chain is broken, it gives the first broken entry, highlights it and links to it.
- **Export (.zip)** downloads with the session token.
- The viewer drawer shows the slip byte for byte in `ReceiptPreview`, with the previous hash and the hash.
- *Reports* in the sidebar is now a group. X/Z, PLU and detailed reports come in steps 55–57.

## Acceptance criteria (T19)

- [x] **Journal text equals the printed slip byte for byte (RRA #44).** Test: `renderText()` output is stored, then read back through the API, and compared byte for byte.
- [x] **No sale completes without a journal row (CIS 7.14).** `append` runs in the approving transaction; the rollback test shows the entry and the approval go together. Step 33 calls it in Tx B.
- [x] **Manually editing a row is detected by verify.** Test: the trigger is disabled, row 3 of 5 is edited, and verify reports `firstBrokenId` = that row with `checked: 3`.

## Decisions

- **No `app_role` exists** in this DB setup, so the trigger is the protection (same as in CMSR-60). The conditional `REVOKE` applies wherever that role is deployed.
- **`/audit/journal/devices` was added** for the page's device picker; the existing device endpoints are per branch.
- **Rows are locked per device, not per row:** locking the device row also serializes the very first entry of a device.

## Migrations

- `20261201150000_electronic_journal`. Applied to `erp_cmsr`.

## New dependencies

- `archiver` (in the stack table) and `@types/archiver`.

## Screenshots

- `docs/pr/cmsr-81-screenshots/01-journal-verify.jpg`: Verify chain on the demo device. There are no entries yet; the first ones come with sales in step 33.

## Tests

`journal.test.ts` (8):
- a chain of 5 verifies
- an edited row is detected with the right id
- UPDATE and DELETE are blocked
- 8 parallel appends give one chain and one genesis entry
- rollback means no row
- the text is byte-for-byte equal to `renderText`
- list, filter, verify and tenant isolation
- the zip export (content type, file name, PK header, manifest) and its audit entry

## Env

None.
