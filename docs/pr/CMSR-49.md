# CMSR-49 POS till UI

Step 34 · RRA #19. Dependencies (03, 09, 19, 23, 31, 32, 33) are present.

## Product decision during the work (requested by the product owner)

**The POS is part of the back office**: *Sales › POS* (`/sales/pos`) replaces "New invoice". There is no separate POS app.
- **Normal mode:** the POS sits inside the normal back-office layout (sidebar and top bar).
- **Full screen** (till mode): covers the window and asks the browser for real full screen. It uses the mockup's navy bar with branch, cashier, VSDC status and *Exit full screen*.
- **Layout and colours:** the layout follows the supplied mockups in the back office's own colours (navy and brand blue). **Products take about 75 % of the width** on the left; the current sale is a compact column on the right (at least 320 px). Each cart line has two rows: name, tax badge, total and ✕; then − qty +, unit price and discount %.
- **Removed:** `apps/pos`, with its launch config, Docker service, nginx route and CORS port; the earlier back-office *New invoice* page; and `QuickCustomerModal`, replaced by the customer dropdown. `AGENTS.md` (stack table, repo layout) and `.env.example` were updated.
- **PWA:** the **back office itself is the installable PWA**. Its manifest opens on `/sales/pos`.

## What was built

**API**
- **`GET /pos/bootstrap`** (`sales.create`, branch scope): everything the till needs in one call.
  - The active catalogue in a light form: id, item code, name, barcode, prices L1–L5, tax type, product type, category and **stock on hand in the branch** (none for services).
  - Categories, payment methods (code class 07), tax rates, branch receipt messages, settings, and the cashier's override right.
  - **Strong ETag; `If-None-Match` → 304.** The till re-asks every 15 minutes and gets a 304 until something changed.
- **`GET /sales/invoices/:id/receipt.pdf`** (invoice read permissions): the signed invoice as a PDF download, `invoice-NS-<n>.pdf`.
  - The journaled receipt text unchanged, in Courier, on a thermal-roll page (80 mm, or 58 mm for 40-column receipts), with the QR code where the receipt has its `[QR]` line. Built with **pdfkit** (`sales/receiptPdf.ts`).
  - Only a signed invoice has one: an unsigned or failed invoice gets **409 RECEIPT_NOT_AVAILABLE**.

**Back office: Sales › POS (`features/pos/`)**
- **Products (left):**
  - A **scan or search** box (F2).
  - **Keyboard-wedge barcode listener:** fast keystrokes ending in Enter count as a scan, anywhere outside normal inputs and in the search box. It adds the item, or increments it if already in the cart. An unknown code is checked with `/items/lookup`, then a toast is shown.
  - Category chips and product cards with the price for the current price group. **Products already in the cart stay highlighted** (blue outline and a quantity badge); the stock on hand and "Out of stock" are shown as small text.
- **Current sale (right):**
  - **Hold / Recall** (IndexedDB, survives a reload).
  - A **customer dropdown** (F4): search by name, TIN, mobile or customer number; "Walk-in". When nobody matches, **New customer** opens the customer drawer (with the RRA TIN check) and selects the saved customer.
  - A **price-group** picker: Retail or groups 1–5. Picking a customer sets their group, and the cart **re-prices**.
  - **Client details** (the shared `ClientSection`: TIN, purchase code, mobile).
  - The line table: item; qty with −/+ and up to 3 decimals; unit price; discount %; tax letter; total; ✕.
  - A large **Total due** that shrinks its font to fit, so **any amount shows in full** (e.g. RWF 99,999,999,999.99), and **Pay · F8**.
- **Stock:**
  - **Goods without stock cannot be added:** tiles show "Out of stock" and are disabled.
  - Neither a tap, + nor a typed quantity can go above the stock on hand.
  - A line can never stay at quantity 0.
  - The server stock check (CMSR-45) also turns a line red when stock has changed since.
- **Discounts:** a discount up to the `maxLineDiscountPct` setting, or any discount with `sales.discount.override`; the API enforces the same rule.
- **Payment screen:**
  - Methods from code class 07; cash tendered with quick note amounts; change.
  - The screen is built as **rows**, so split payments (step 41) only add rows.
  - Pay is disabled when the VSDC is BLOCKED or the branch has no device, with the reason.
- **Submit:** `POST /sales/invoices` with **one Idempotency-Key per cart**.
  - **On success, a "Payment successful!" confirmation card** (per the supplied mockup), which fits a 1366×768 screen without scrolling:
    - a large **Change due**
    - detail rows: **Total paid**, **Payment method**, **Cash tendered**, **Receipt number** (e.g. `7/7 NS`), **Invoice** (`NS 7`), **Date · cashier**
    - a note "Signed by the VSDC · SDC ID …"
    - **View receipt** (the receipt exactly as journaled)
    - **Print receipt** (direct browser print until step 35), **Download invoice** (the PDF above) and **New sale** (Enter)
  - **On error:** an inline API error, and the **cart is kept**; 881–884 open Client details on the right field.
- **Totals** are computed with **`@cmsr/tax-engine`**, the same functions as the API, so the screen equals the receipt.
- **Shortcuts:** F2 search, F4 customer, F8 pay, Esc closes the open screen, otherwise asks to cancel the sale.

**PWA (`apps/backoffice/vite.config.ts`, vite-plugin-pwa)**
- Manifest: name, icons 192 / 512 / maskable plus the Apple touch icon, `start_url: /sales/pos`, standalone, navy theme.
- Service worker: precaches the app shell. `/api/v1/pos/bootstrap` is cached **network first**, so the till opens with its catalogue even on a flaky network.
- **Selling always needs the API:** no offline receipts (RRA: signature before printing).

## Acceptance criteria

- [x] **Full cash sale in under 30 s for 5 items.** Scripted in the browser against the dev stack and mock VSDC: 5 items → F8 → Enter → signed in **7.2 s** (NS 4, receipt 4/4 NS), including 0.15 s pauses between taps (screenshot 05).
- [x] **Large totals (e.g. 99,999,999,999.99) display correctly.** The formatter works on decimal strings (unit tests up to 18 digits); the Total due auto-fits; a POS page test shows `RWF 99,999,999,999.99`.

## Tests

- **`format.test.ts`:** 13+ digits, rounding, negatives, no float errors.
- **`cart.test.ts`:** merging lines, 3-decimal quantities, removal at 0, one key per cart, **re-pricing on a price-group change**, an invalid quantity kept out of the totals.
- **`useBarcodeWedge.test.tsx`:** a scanner burst counts as a scan; slow typing and short bursts don't; normal inputs are left alone; the search box opts in.
- **`PosPage.test.tsx`:** stock limits and out-of-stock tiles, **price-group re-pricing**, a **large total**, the **BLOCKED banner disabling Pay** (and F8), F8 → payment → change.
- **api `pos.test.ts`:** bootstrap content, stock, ETag/304, override right, permission.
- **api `receiptPdf.test.ts`:** 80 mm vs 58 mm page, QR image present only with a payload. **`sales.test.ts`:** T06 downloads the signed invoice's PDF (type, file name, `%PDF-`); a FAILED invoice gets 409.
- **Invoices page:** the invoice drawer has **Download PDF** for signed invoices (shared `lib/download.ts`, also used by the journal zip export).

**Playwright e2e** (`apps/backoffice/e2e/pos.e2e.ts`, run with `pnpm --filter @cmsr/backoffice test:e2e`): 4 tests, all passing.
- **Scan 5 items and pay cash in under 30 s.** The test types the barcodes like a scanner, F8 → Enter, about 4.4 s. It also checks the Idempotency-Key header and the request body.
- **A large total displays in full** (RWF 99,999,999,999.99, not cut off), also on the payment screen.
- **The BLOCKED banner disables Pay** (and F8).
- **A price-group change re-prices the cart**, and the product stays highlighted.
- The sale test also clicks **Download invoice** and checks the browser saves `invoice-NS-15.pdf`.

How it runs:
- The API is mocked in the browser (`page.route`), so the suite needs no database or VSDC.
- It drives **Google Chrome** (`channel: 'chrome'`, override with `PW_CHANNEL`): Playwright 1.65's own Chromium no longer supports macOS 13, the development machine's version.
- `test:e2e` is a separate script and not part of `pnpm test`, because it needs Chrome. `test-results/` and `playwright-report/` are git-ignored.

## Decisions

- **Re-pricing and limits happen on the till for speed;** the API re-checks everything at signing (prices, discounts, stock with row locks).
- **No PIN lock screen in this step:** the POS uses the back-office session. `/auth/pin-unlock` (step 03) can be wired in when tills are shared.
- **Product images are initials:** items have no photo field yet.
- **New dev dependency `@playwright/test`** (named in the agent prompt) for the e2e suite.
- **New API dependency `pdfkit`** (and `@types/pdfkit`): invoices are PDFs built on the server from the journaled text, so the download is identical to what was signed and journaled. Print receipt keeps the browser print until the printing service (step 35).
- **The compact line layout stays up to 1536 px:** the POS shares the screen with the sidebar, so the tax letter moves under the item name.

## Migrations / env

- No migrations.
- `.env.example`: `CORS_ORIGINS` no longer lists port 5174.

## Screenshots (`docs/pr/cmsr-49-screenshots/`)

1. `01-pos-in-layout.jpg`: POS inside the back office, products at about 75 %, selected items highlighted
2. `02-full-screen-till.jpg`: full-screen till mode
3. `03-customer-dropdown.jpg`: customer dropdown with **New customer**
4. `04-payment.jpg`: payment screen with change
5. `05-sale-completed.jpg`: the "Payment successful!" card with change due, sale details, Print receipt, Download invoice and New sale
6. `06-invoice-pdf.png`: the invoice PDF (NS 7) rendered: the journaled receipt with its QR code
