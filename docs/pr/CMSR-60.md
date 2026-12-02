# CMSR-60 Receipt counters and signature storage

Step 28 · RRA #50, #51. Depends on step 08 (Device) and step 26 (buildQrPayload); both are present.

## What was built

**API (`apps/api/src/modules/receipts/`)**
- **`InvoiceSignature`**, insert-only.
  - Fields: `invoiceId` (PK, plain column; step 33 adds the FK), `deviceId` (FK), `label`, `rcptNo`, `totRcptNo`, `internalData`, `receiptSign`, `vsdcIssuedAt`, `sdcId`, `mrcNo`, `qrPayload`, `rawResponse`.
  - A `BEFORE UPDATE OR DELETE` trigger raises an error, and `REVOKE UPDATE, DELETE … FROM app_role` runs when that role exists.
- **`ReceiptCounter(deviceId, label)`**: `lastNo`, plus `mismatchAt` / `mismatchNote` for the last mismatch. The total counter is the existing `Device.lastSaleRcptNo`.
- **`signature.service.saveFromSaveSales(tx, { invoiceId, deviceId, label, response, userId? })`**: step 33 calls it inside the transaction that marks the invoice APPROVED.
  - **Mapping:** `data.rcptNo` → rcptNo, `totRcptNo`, `intrlData` → internalData, `rcptSign` → receiptSign, `vsdcRcptPbctDate` (yyyyMMddHHmmss in Kigali time) → vsdcIssuedAt, `sdcId`, `mrcNo`, `qrPayload = buildQrPayload(...)`, `rawResponse` = the full envelope.
  - **Counters:** the label row and the device row are locked `FOR UPDATE`, always in that order. Expected = last + 1. On a mismatch the **VSDC wins**: the mirror takes the VSDC value, a warning is logged, and an audit entry is written (`ReceiptCounter`, reason `COUNTER_MISMATCH: …`).
  - **Invalid answers** (not 000, missing counters, a bad date, a missing signature on NS/NR/CS/CR) → 502 `VSDC_RESPONSE_INVALID`, and nothing moves.
- **`GET /receipts/counters?deviceId=`** (`reports.xz`, also `settings.manage` and `audit.view`): the last number per label, the total, and the last mismatch. Used by X/Z reports in step 55.
- `vsdc-types`: the `saveSales` request and response were rewritten to the real spec payloads (needed here and in step 33).

**Back office**
- *Settings › Company & branches › Device*: a **Receipt counters** panel with one row per label (NS…PS) and the total counter. It shows a warning when the last answer was a mismatch.

## Acceptance criteria

- [x] **Copies reprint exactly the stored signature data.** Signatures are stored insert-only with the full raw answer and the QR payload; UPDATE and DELETE are refused by the DB. The reprint itself is checked again in step 37 (copies).
- [x] **Counter test: 10 NS + 2 NR → NS 10, NR 2, total 12.**

## Decisions

- **No `app_role` exists** in this project's DB setup: the API connects as the schema owner. Protection is therefore the trigger, as for the stock ledger in step 21. The conditional `REVOKE` applies wherever a restricted `app_role` is deployed.
- **`qrPayload`, `internalData` and `receiptSign` are nullable.** Training and proforma receipts have no signature (CIS spec 16, 17), so they have no QR.
- **`deviceId` and `label` were added to `InvoiceSignature`** (the issue's model doesn't list them) so a signature identifies its counter without joining the invoice.
- **A mismatch never blocks a sale.** The VSDC is the authority; managers see the warning in the panel and the audit log.

## Migrations

- `20261201140000_receipt_counters`: `InvoiceSignature` (with CHECK constraints, the immutability trigger and the conditional REVOKE) and `ReceiptCounter`. Applied to `erp_cmsr`.

## Screenshots

- `docs/pr/cmsr-60-screenshots/01-counters-panel.jpg`

## Tests

`receipts.test.ts` (11):
- 10 NS + 2 NR
- mismatch: VSDC numbers kept, note, audit, next receipt continues
- two tills in parallel
- stored QR = `buildQrPayload` output (the sample gives `27102021#162114#SDC010000005#27/32 NS#…`)
- training answer stored without signature
- invalid answers refused and nothing moved
- UPDATE and DELETE rejected by the DB
- endpoint permissions and tenant isolation

## Env

None.
