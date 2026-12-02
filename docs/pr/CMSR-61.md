# CMSR-61 Receipt printing (ESC/POS) and invoice PDFs (A4 + 80 mm)

Step 35 · RRA #17, #18, #46, #49, #52, Test T18. Depends on steps 07 (VSDC client), 08 (device),
25 (tax engine), 27 (receipt renderer), 28 (counters/signature), 29 (journal) and 33 (normal sale);
all are present. **Step 10 (CMSR-21, TIN change service reset) is still missing**, as reported for
the previous steps; nothing in this task uses it.

## What was built

**Shared (`packages/shared/src/printers.ts`)**
- Printer schemas and DTOs (name, host, port, 58/80 mm paper, default flag, active), hostname/IP
  validation, and the `settings.manage` / `audit.view` permission sets.
- `PRINT_FORMATS` = `A4` | `MM80`, `format` on the print request (default `MM80`) and on the PDF query
  (default `A4`).
- `printInvoiceSchema` (`printerId`, `transport: NETWORK | BROWSER`, `format`) and
  `invoicePdfQuerySchema`.
- `printedAt` on `SalesInvoiceDto`; `PrintInvoiceResultDto` carries the paper of a browser print.

**ESC/POS (`packages/receipt-renderer/src/escpos.ts`)**
- Converts the **journaled receipt text** to ESC/POS: initialise, code page, alignment, bold/double
  height, cut, the QR through `GS ( k`, and the `[RRA LOGO]` placeholder mapped to the printer logo
  command.
- Width-aware: a 48-column receipt is refused on 58 mm paper by the API.

**API (`apps/api/src/modules/printing/`, `apps/api/src/lib/printer/`)**
- `Printer` CRUD: branch-scoped, `settings.manage` to change and also readable by `audit.view`;
  deactivated, never deleted; one active default per branch (partial unique index); test slip.
- `POST /sales/invoices/:id/print`:
  - NETWORK: only an APPROVED, journaled, signed invoice; sends the stored text as ESC/POS to the
    branch's default (or chosen) printer; no DB transaction open during the network write.
  - BROWSER: renders the invoice template and marks the first print; `format` chooses A4 or 80 mm.
  - The original prints **once**: `409 ALREADY_PRINTED` after `printedAt`; a 60-second
    `printClaimedAt` lease gives `409 PRINT_IN_PROGRESS`; an expired lease, or bytes written but not
    confirmed (`502 PRINTER_UNCONFIRMED`), counts as printed.
  - Errors: `409 RECEIPT_NOT_AVAILABLE`, `PRINTER_NOT_CONFIGURED`, `PRINTER_INACTIVE`;
    `422 PRINTER_WIDTH_MISMATCH`; `502 PRINTER_UNREACHABLE` (lease released, retry allowed).
  - Writes `printedAt`, `printedById`, `printedOnPrinterId` and an `EXPORT` audit entry in the same
    transaction as the state change.

**A4 and 80 mm invoice documents (from `invoice-templete/`)**
- `packages/receipt-renderer/src/invoice-template.ts`: printable HTML for A4 (company and RRA logos,
  parties, item table, SDC block, QR, totals, footer) and 80 mm (narrow invoice, refund/training
  banners, item lines, totals, SDC block, QR).
- `apps/api/src/modules/sales/invoicePdf.ts`: the same invoice as a PDF through pdfkit, A4 (595×842 pt)
  or 80 mm (227 pt wide, height grows with content).
- `GET /sales/invoices/:id/receipt.pdf?format=A4|MM80` returns
  `invoice-<label>-<no>-A4.pdf` / `-80mm.pdf`.
- Both layouts render from the same `ReceiptInput` as the journaled receipt. Company name, TIN,
  address, phone, email, items, item codes, tax rates and totals, payments, SDC ID, receipt number,
  internal data, signature, MRC, CIS version, QR and dates all come from the database/RRA data —
  no company or sale value is hardcoded.
- Logos are the supplied template assets, unchanged: `apps/api/assets/invoice/company-logo.png`
  (used when the company has no `logoUrl`) and `rra-ebm-logo.png` (always).

**Back office**
- *Settings › Printers*: list, add, edit, default, activate/deactivate and test print (loading, empty
  and error states; i18n in `en.ts`).
- POS receipt screen: **Paper** selector (A4 / 80 mm) used by both **Print receipt** and
  **Download invoice**. A4 always opens the browser print dialog; 80 mm tries the network printer and
  falls back to the browser template when no printer is configured.
- *Sales › Invoices* drawer: paper selector, **Print original** (disabled once printed, with the
  step-37 copy hint) and **Download PDF** in the selected paper.

## Acceptance criteria

- [x] **A receipt prints only after the VSDC signature.** The print service refuses any invoice that is
  not `APPROVED`, has no journal entry or has no signature (`409 RECEIPT_NOT_AVAILABLE`).
- [x] **What prints is exactly what was signed and journaled.** NETWORK printing encodes the stored
  journal text byte for byte; the text is never re-rendered. HTML/PDF are explicitly documents, not the
  official thermal receipt, and are generated from the stored invoice and signature.
- [x] **An original prints once.** `printedAt` is set in a transaction; later attempts answer
  `ALREADY_PRINTED`. Concurrent tills are serialised by the `FOR UPDATE` lease, and an expired lease is
  treated as printed. Reprints belong to step 37 (CS/CR).
- [x] **Printers are branch data.** Every query filters by `companyId` and `branchId`; other branches'
  printers give 404. A printer is deactivated, never deleted.
- [x] **Paper option for invoices: A4 and 80 mm**, for both browser printing and PDF (`format`), with
  the template layouts.
- [x] **Nothing company- or invoice-specific is hardcoded.** Values come from `ReceiptInput`; the two
  supplied logos are bundled as-is and a company logo overrides the template company logo.
- [x] **Permissions and audit.** Print uses `sales.create` (copies will need `sales.copy` in step 37);
  printer management uses `settings.manage`, reads also allow `audit.view`. Printing writes an
  `EXPORT` audit entry.
- [x] **OpenAPI and tests** cover the new endpoints, formats and error cases.

## Migrations

- `20261201190000_printing`
  - `Printer` table (CHECKs on port, paper and name; unique name per branch; one active default per
    branch; FKs to company and branch).
  - `SalesInvoice.printedAt`, `printedById`, `printedOnPrinterId`, `printClaimedAt` (+ index and FKs).
  - Redefines the CMSR-56 `block_approved_invoice_update()` trigger so only these print-metadata columns
    may change on an APPROVED invoice; every fiscal field stays immutable.

Applied to `erp_cmsr` with `prisma migrate dev`.

## Env

- `PRINT_TIMEOUT_MS` (default `5000`): network printer TCP timeout. Added to `apps/api/src/lib/config.ts`,
  the test setup and `.env.example`.

## Tests

- `packages/receipt-renderer/src/escpos.test.ts` (9): command bytes, bold/double, QR, logo, cut.
- `packages/receipt-renderer/src/invoice-template.test.ts` (5): A4 layout, 80 mm, refund negatives,
  TS/PS without signature or QR, own vs template logo, money formatting.
- `apps/api/src/modules/printing/printers.test.ts` (8): CRUD, default switching, deactivation,
  permissions, tenant isolation, test slip.
- `apps/api/src/modules/printing/print.test.ts` (9): ESC/POS bytes and cut, first print recorded,
  second print refused, browser A4 and 80 mm templates with logos/QR/company data, A4/80 mm PDF
  downloads, width mismatch, unreachable printer retry, expired lease, lease in progress, unsigned
  invoice, PDF still available after printing.
- `apps/api/src/modules/sales/sales.test.ts` (11): the normal-sale suite, including the default A4 PDF
  and its file name.
- Full `pnpm lint`, `pnpm typecheck`, `pnpm test`: all green except the pre-existing timing-sensitive
  `itemClasses.test.ts` p95 check (passes when run alone; unrelated to this task).

## Screenshots

Screens added/changed: *Settings › Printers*, POS receipt paper selector, invoice drawer paper selector.
No browser was available in this environment, so the images were not captured; the UI is covered by
build/typecheck only.

## Deliberately left out

- **CS/CR copies** (step 37, CMSR-52): a second print is refused rather than silently printed; the copy
  flow will sign a `salesTyCd = C` receipt and print it with the COPY banner.
- **Physical print confirmation**: raw ESC/POS has no status channel. A job whose bytes reached the
  printer is marked printed (`unconfirmed` audit flag) rather than risking a duplicate original.
- **Step 10 (CMSR-21)** remains unimplemented, as noted in earlier PRs.

## Browser printing caveat

A4 printing uses the browser's print dialog. The server marks the first print when it returns the
document; if the user cancels the dialog, the original still counts as printed (fiscal-safe: never two
originals). Managers can reprint as a CS copy from step 37.
