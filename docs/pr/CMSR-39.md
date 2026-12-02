# CMSR-39 Purchase code and client identification

Step 32 · RRA #35, #37 · Test T08. Depends on step 23 (Customer.isBusiness, TIN lookup) and step 12 (code catalogue); both are present.

## What was built

**Shared (`packages/shared/src/sales.ts`)**
- **`saleClientSchema`** (zod): `customerId?`, `custTin?`, `custName?`, `custMobile?`, `purchaseCode?`, for the POS and the back office.
- **`validateSaleClient(input, customer, { requireMobileWithoutTin })`**, pure. It returns `{ custTin, custNm, custMobile, prcOrdCd }` or a list of issues.
  - **With a TIN** (from the saved customer or typed): the TIN must have 9 digits (`CUSTOMER_TIN_FORMAT`).
  - The buyer name is required (`CUSTOMER_NAME_REQUIRED`): the VSDC gets `custNm`.
  - The **purchase code is required** (`PURCHASE_CODE_REQUIRED`) and must be exactly 6 letters or digits (`PURCHASE_CODE_FORMAT`).
  - **Without a TIN:** the mobile is required only when the company setting `requireMobileWithoutTin` is on. A mobile, when given, must match `07XXXXXXXX` (`MOBILE_FORMAT`). A purchase code without a TIN is ignored.
- **`saleClientErrorField(error)`** maps API errors to form fields: 881–883 → purchase code, 884 → TIN, plus the rule fields.
- **`<ClientSection value onChange api errors requireMobile />`** in `@cmsr/shared/react`, used by the POS and back-office invoice screens.
  - Customer picker: search by TIN, mobile or name; pick or change.
  - TIN with **Check with RRA**, which fills the name.
  - Buyer name.
  - **Purchase code**: shown and required when there is a TIN; 6-character mask; helper text "Code sent by RRA to the buyer".
  - Mobile.
  - Inline errors.
- **New setting** `requireMobileWithoutTin` (default **off**), editable in *Settings › System* (yes/no).

**API (`apps/api/src/modules/sales/clientRules.ts`)**
- **`resolveSaleClient(db, input, { companyId })`**:
  - loads the saved customer (another company → 404 `CUSTOMER_NOT_FOUND`; deactivated → 422 `CUSTOMER_INACTIVE`) and the setting;
  - runs `validateSaleClient`, and throws AppError 400 with the first issue's code and `details.field` / `details.issues`.
- **VSDC results at signing:** 881, 882, 883 and 884 already map, through `vsdcResultError` (CMSR-32), to 422 `PURCHASE_CODE_REQUIRED` / `PURCHASE_CODE_INVALID` / `PURCHASE_CODE_USED` / `CUSTOMER_TIN_INVALID`, each with a plain message and the field. Step 33 sets the invoice to FAILED on these, and nothing prints.

## Acceptance criteria (T08)

- [x] **A missing, invalid or reused code blocks the receipt with the right message.** Missing and malformed codes are blocked by the rules before signing. Invalid and reused codes (882, 883), and a mandatory code (881), come back from the VSDC: they are mapped and tested here, and step 33 turns them into a FAILED invoice.
- [x] **The receipt prints the client TIN, name and mobile.** Covered by the CMSR-58 renderer test. The full T08 flow runs in step 33.

## Decisions

- **The purchase code is required for any sale with a buyer TIN**, not only for customers marked "business". The description says "business customer with TIN", while the agent prompt and VSDC rule 881 ("purchase code mandatory") apply to any buyer TIN. The stricter rule is the safer one for fiscal compliance.
- **The rules live in `packages/shared`** so the POS can pre-check with exactly what the API enforces. `clientRules.ts` keeps the DB and settings parts.

## Tests

- **shared:** `sales.test.ts` (every rule; the 881–884 field mapping; stock-check helpers) and `ClientSection.test.tsx` (the purchase code appears with a TIN, RRA fill, a discarded TIN, inline API error, picking a saved customer)
- **api:** `clientRules.test.ts` (7): saved customer plus purchase code, unknown/foreign/deactivated customer, the setting on and off, and 881–884 → error code, message and field

## Migrations / env

None. The setting lives in `AppSetting`.
