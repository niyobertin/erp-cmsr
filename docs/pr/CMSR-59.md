# CMSR-59 QR code and signature formatting

Step 26 · RRA #31, CIS 7.24, 7.25. Depends on step 01.

## What was built

`packages/receipt-renderer/src/sdc-format.ts` contains pure functions, exported from the package:

- **`formatCounter(rcptNo, totRcptNo, label)`** returns `"27/32 NS"`. It refuses non-positive counters and unknown labels.
- **`dash4(s)`** inserts `-` after every 4th character, never at the end; null or empty gives `''`.
  - `GZGG-IZLY-TJSS-D7YL-YLGI-IG6F-CY`
  - `TQZM-KL57-AGBM-STPO`
- **`buildQrPayload({ vsdcIssuedAt, sdcId, rcptNo, totRcptNo, label, internalData, receiptSignature })`** returns `ddmmyyyy#hhmmss#sdcId#sdcReceiptNo#internalData#receiptSignature`, in Africa/Kigali time (through `@cmsr/shared` `toVsdcDateTime`). It refuses empty fields and `#` inside a field.
- **QR images:**
  - `toQrImage(payload, { size })`: PNG bytes from `qrcode`, for PDF receipts
  - `toQrDataUrl(payload)`: for HTML previews
  - `escPosQr(payload, { moduleSize })`: ESC/POS `GS ( k` commands (model 2, module size, error correction M, store, print) for step 35

## Assumptions to confirm on the RRA Test VSDC

1. The QR date and time are the VSDC signing time (`vsdcRcptPbctDate`) in Kigali time.
2. `sdcReceiptNo` in the QR is written exactly as printed under RECEIPT NUMBER (`"27/32 NS"`).
3. Internal data and signature go into the QR **without** dashes; the dashes are only on the printed text.

## Acceptance criteria

- [x] **Unit tests for the QR string and dash formatting.** The sample response (rcptNo 27, totRcptNo 32, intrlData `GZGGIZLYTJSSD7YLYLGIIG6FCY`, rcptSign `TQZMKL57AGBMSTPO`, 20211027162114) gives `27102021#162114#SDC010000005#27/32 NS#GZGGIZLYTJSSD7YLYLGIIG6FCY#TQZMKL57AGBMSTPO`. Dash formatting is tested for 16- and 26-character inputs, and the counter for all 7 labels.
- [ ] **The QR scans correctly on a printed roll.** Done in step 35 with a printer. For now, the generated PNG decodes back to the same string with `jsqr`.

## Dependencies

- `qrcode` (listed in the stack table) and `@cmsr/shared`
- Dev: `jsqr` and `pngjs`, for the decode test

## Tests

16 tests.

## Migrations / env

None.
