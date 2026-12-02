# Printing (CMSR-61)

Receipts and invoice documents.

## Endpoints

| Method  | Path                                                     | Permission                      | Purpose                                                                          |
| ------- | -------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/settings/printers`                              | `settings.manage`, `audit.view` | Printers of the active branch (`includeInactive=true` to show deactivated ones). |
| `POST`  | `/api/v1/settings/printers`                              | `settings.manage`               | Add a raw network printer.                                                       |
| `PUT`   | `/api/v1/settings/printers/:id`                          | `settings.manage`               | Change name, address, port, paper or the default flag.                           |
| `PATCH` | `/api/v1/settings/printers/:id/active`                   | `settings.manage`               | Activate or deactivate (printers are never deleted).                             |
| `POST`  | `/api/v1/settings/printers/:id/test`                     | `settings.manage`               | Send a test slip.                                                                |
| `POST`  | `/api/v1/sales/invoices/:id/copy`                        | `sales.copy`                    | Create and sign a CS/CR copy linked to an approved NS/NR invoice.                |
| `POST`  | `/api/v1/sales/invoices/:id/print`                       | `sales.create`, `sales.copy`    | First print of an invoice or its signed copy.                                    |
| `GET`   | `/api/v1/sales/invoices/:id/receipt.pdf?format=A4\|MM80` | `invoices.read`, `audit.view`   | Invoice document as a PDF.                                                       |

Every printer route is branch-scoped (`x-branch-id`) and audited. A printer is deactivated, never
deleted, so past receipts keep the printer that printed them.

## First print of the original

The printed thermal receipt is the text stored in the electronic journal, byte for byte, encoded as
ESC/POS (`@cmsr/receipt-renderer`). The first print is recorded on the invoice (`printedAt`,
`printedById`, `printedOnPrinterId`):

- bytes sent and acknowledged → `printedAt` is set;
- bytes reached the printer but the printer did not confirm → `printedAt` is set with an `unconfirmed`
  audit flag (never risk a duplicate original);
- printer unreachable before bytes were sent → the lease is released and the print may be retried;
- a second print answers `409 ALREADY_PRINTED`; reprints are CS/CR copies signed by the VSDC (step 37).

A 60-second `printClaimedAt` lease stops two tills printing the same original at once. An expired lease
counts as printed. The network write runs with no database transaction open.

## Copy receipts (CMSR-52)

`POST /sales/invoices/:id/copy` creates a new CS (sale) or CR (refund) invoice from the original's
stored lines, payments and exact saveSales request. It is signed by the VSDC before printing and
appended to the electronic journal. The copy has a COPY watermark and title, the non-official notice,
and a reference to its source invoice. It does not post stock or accounting changes. The invoice
detail's Copies tab shows the issuer, time and copy SDC receipt number.

The print endpoint prints the copy's journaled text. Printing a copy does not change the original's
print marker; trying to print the original again still answers `409 ALREADY_PRINTED`.

## Paper and formats

- `transport: "NETWORK"` writes ESC/POS bytes and always prints the journaled 80 mm receipt text. The
  printer's paper width (58 or 80 mm) is checked; a 48-column receipt on a 58 mm printer answers
  `422 PRINTER_WIDTH_MISMATCH`.
- `transport: "BROWSER"` returns `receiptHtml` and marks the first print. `format` selects the paper:
  `A4` (default `MM80` for the POS print button) renders the A4 invoice sheet, `MM80` renders the 80 mm
  invoice. A4 printing always goes through the browser print dialog.
- `GET .../receipt.pdf` renders the same invoice as a PDF in `A4` (default) or `MM80` and names the
  file `invoice-<label>-<no>-A4.pdf` / `invoice-<label>-<no>-80mm.pdf`.

The A4/80 mm layouts follow the supplied templates in `invoice-templete/`. All values come from the
invoice, the company, the RRA codes and the VSDC signature; nothing about a company or a sale is
hardcoded. Logos:

- company logo: `Company.logoUrl` when set, otherwise the bundled template logo;
- RRA EBM badge: always the bundled template logo.

Both images are stored unchanged in `apps/api/assets/invoice/` (`company-logo.png`, `rra-ebm-logo.png`)
and are loaded once per process (`invoiceAssets.ts`).
