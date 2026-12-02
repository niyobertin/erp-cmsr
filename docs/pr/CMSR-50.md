# CMSR-50 Normal sale (NS) end to end

Step 33 · RRA #8, #14, #15, #16, #69 · Tests T06, T07. Dependencies (steps 07, 08, 09, 11, 21, 23, 25, 26, 27, 28, 29, 31, 32) are all present. Step 30's lock migration follows this PR (CMSR-56).

## What was built

**Data (`20261201160000_sales`, `20261201170000_sales_vsdc_response`)**
- Enums `SalesType`, `ReceiptType` and `InvoiceStatus`, and the tables `SalesInvoice`, `SalesInvoiceLine` and `InvoicePayment`, with the issue's fields and the CMSR-69 payment shape.
- Added beyond the issue's model:
  - `companyId` (tenant rule) and `warehouseId` (stock)
  - `rraResultCd` / `rraResultMsg` for FAILED signings
  - `vsdcResponse` (see the safety rule below)
- Constraints: unique `idempotencyKey`, unique `(branchId, invcNo)`, CHECK constraints (positive amounts, TIN format, purchase code only with a TIN).
- **The FK `InvoiceSignature.invoiceId → SalesInvoice`** (left open by CMSR-60) is added `NOT VALID`, so old test rows are not re-checked; every new row is.
- `IdempotencyKey` table.
- The dashboard placeholder `SalesInvoice` (643 demo rows) is **renamed `DashboardSale`**. The dashboard now adds signed NS invoices (APPROVED or REFUNDED) to the demo history: totals, daily chart, recent transactions, and cost from the line `costAmt`.

**Idempotency (`middleware/idempotency.ts`)**
- The `Idempotency-Key` header is required (8–100 characters) and scoped to the company.
- Same key + same body after a success → the stored response, with `Idempotent-Replayed: true`. Another body → 409 `IDEMPOTENCY_KEY_REUSED`. A request still running → 409 `IDEMPOTENCY_IN_PROGRESS`, which covers a double click.
- Only successes are stored, and they are stored **before** the response is sent. After an error the key is released so the fixed cart can be sent again.

**API (`modules/sales/`)**
- **`POST /sales/quote`**: client rules → price for the buyer's price group (`resolvePrice`) → tax engine → payment check. Nothing is saved or locked.
- **`POST /sales/invoices`**: `sales.create` → branch scope → `requireInitializedDevice` → `requireVsdcAvailable` → validate → idempotency → audit.
  - **Tx A:** `resolveSaleClient` (CMSR-39), prices, discount and price-override rules, `assertSellable` with row locks (CMSR-45), the tax engine, payment rules, a **pre-flight** check, `invcNo = Device.lastSaleInvcNo + 1` (row lock), then the invoice is inserted PENDING_SIGNATURE with lines (snapshot of item code, class, name and units; `costAmt`) and payments.
  - **saveSales** is called with no transaction open and no automatic retry. The payload follows the issue sample exactly: `salesTyCd N`, `rcptTyCd S`, `salesSttsCd 02`, `pmtTyCd` = the largest payment, `cfmDt` / `salesDt` / `stockRlsDt`, `receipt{}` with the branch top and bottom messages and `rptNo` 1 until Z reports exist (step 55), and `itemList` with tax-engine values.
  - **On 000 (Tx B):** `saveFromSaveSales` (signature and counters) → APPROVED → `renderText` → `journal.append` → `stockLedger.post(11, 'A', custTin / custNm)` (stock and stock-master outbox rows, in order) → `accountingHook.postSale` (no-op until step 62) → audit. The response is **201 `{ invoice, receiptText, receiptHtml, change }`**.
  - **Any other result code** → FAILED with the RRA result; nothing is posted; the mapped error is returned (e.g. 882 → 422 `PURCHASE_CODE_INVALID` on the purchase code field). **Timeout or network error** → FAILED, 503; nothing is queued or printed.
  - **Payments:** the sum must cover the total; only cash may exceed it, and the excess is the change. The cash line is stored net of the change, so the receipt and the totals match.
  - **Discounts and prices:** a line discount above the new setting `maxLineDiscountPct` (default 0), or a price change, needs `sales.discount.override` (403 otherwise).
- **`GET /sales/invoices`** (filters: date, status, label, customer, q) and **`GET /sales/invoices/:id`** (lines, payments, signature, journaled receipt text). They are read-only: no PUT, PATCH or DELETE.
- **socket.io `invoice.approved`** goes to the branch room, through Redis like the other events.
- **VSDC mock:** `saveSales` now counts `rcptNo` per label and `totRcptNo` per tin + branch, returns 26- and 16-character internal data and signature (none on training or proforma) and `sdcId SDC001000001`, and honours `x-mock-result`. Class 12 (stock in/out types, spec tables pp. 73–74) was added to the codes fixture.

**Back office**
- *Sales › New invoice*:
  - Item search; quantity and discount per line; live totals from `POST /sales/quote`.
  - The shared `ClientSection` (buyer, TIN, purchase code, mobile).
  - Payment lines from code class 07, with change or amount due.
  - **Sign and print**: a new UUID key per cart, then the receipt preview and **Print** (browser print of `receiptHtml`, which includes the QR, until step 35).
  - Field errors for 881–884 and stock shortage messages.
- *Sales › Invoices*: list with search and status, and a **read-only** detail (receipt as journaled, signature). Refund / Copy / Print copy are shown disabled and are wired in steps 35–37.

## Acceptance criteria

- [x] **A receipt is printed only after 000; on any error nothing prints and the invoice is FAILED.** Tested for 882 and for the VSDC being down: no signature, journal entry or stock movement; status FAILED.
- [x] **A double click or retried request never creates two signed receipts.** Tested: the same key replays the same invoice and saveSales is called once; two parallel requests with one key → one 201 and one 409.
- [x] **Stock and accounting are posted only for APPROVED invoices.** The ledger and the accounting hook run only in Tx B after 000; tested.

T06 (the sample sale, with the exact JSON asserted with `toStrictEqual`) and T07 (mixed A / B / D lines, saved customer, price group 2, 25 % discount, mobile money + cash with change) pass.

## Safety rule found during the browser check

The first manual sale on the dev DB was signed by the (mock) VSDC, and then **Tx B failed**: stock type 11 was missing from the dev DB's RRA codes. The signature was lost, and a retry would have signed a second invoice. Fixed in two ways:
1. **Pre-flight in Tx A:** everything Tx B needs that could be missing (stock type 11 is an active RRA code; company TIN, trade name and address) is checked **before** signing.
2. **The 000 answer is stored on the invoice at once** (`vsdcResponse`). If Tx B still fails, the API returns 500 `SALE_NOT_COMPLETED`, the invoice stays PENDING_SIGNATURE, and the **same request with the same key finishes it without signing again**. Tested: saveSales is called once and the invoice ends APPROVED with one journal entry.

The stuck dev invoice no. 1 was set to FAILED with an explanatory message.

## Decisions

- **`(branchId, invcNo)` is unique**, as in the issue, with the number taken from the device row. A second device in the same branch would hit the unique index instead of creating a duplicate number.
- **Stock in Tx B uses `allowNegative`:** a signed sale must always post, even if a parallel sale took the last unit between Tx A and Tx B. The row-lock check in Tx A makes that race very unlikely.
- **Catalogue items cannot have a zero price** (an existing DB constraint), so a free service is a manager price change to 0. Tested.
- **`rptNo` = 1** until Z reports exist (step 55).

## Migrations

- `20261201160000_sales`
- `20261201170000_sales_vsdc_response`

Both are applied to `erp_cmsr`.

## New settings / env

- Setting `maxLineDiscountPct` (default 0).
- No new env variables.

## Screenshots (`docs/pr/cmsr-50-screenshots/`)

1. `01-new-invoice.jpg`: cart with live totals (Head office, VSDC OK)
2. `02-signed-receipt.jpg`: signed receipt, 2/2 NS (counter mismatch after the lost dev test, handled by "VSDC wins"), change 1,000
3. `03-invoices-list.jpg`: NS 2 signed, NS 1 failed

## Tests

- **`sales.test.ts` (11):** T06, T07, idempotency (replay, other body, double click), 882 → FAILED then a fixed retry, VSDC down → 503 FAILED, over-stock before save and a free service, payments / discount / price / purchase code, VSDC BLOCKED and permission, quote and reads with tenant isolation, pre-flight before signing, **Tx B failure finished by a retry without re-signing**.
- The receipts, journal and dashboard tests were adapted to the new FK and table.
