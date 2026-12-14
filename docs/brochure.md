# ERP-CMSR: invoicing that RRA can trust

**A Certified Invoicing System (CIS) for Rwandan businesses, built to work with the RRA VSDC.** Sell, stock, buy and report from one system, and know every receipt is signed and every number adds up.

## Features

**Sell anywhere**
- A fast **point of sale**: touch or barcode, split payments (cash, mobile money, card, bank), discounts, buyer TIN and purchase-code checks.
- **Wholesale invoices**, sales orders and credit sales with limits and balances.
- **Refunds, copies, training mode and proformas**, each with its own receipt label and rules.
- Receipts on **80 mm and 58 mm printers**, and as **A4 or 80 mm PDF**.

**Control your stock**
- Items with generated RRA item codes, batches and expiry dates (first-expiry-first-out), stock counts, transfers between branches and processing of raw materials.
- Purchases from RRA-registered suppliers (accept or reject), manual purchases with returns, and customs imports with landed cost.
- Every stock movement is reported to RRA, and the remaining quantity after it.

**Report with confidence**
- **X and Z reports**, PLU report, detailed sales, purchases, stock, items and VAT reports, exported to CSV, Excel and PDF.
- A tamper-evident **electronic journal** of everything printed, with a one-click integrity check.
- Encrypted nightly backups and a read-only view for the RRA auditor.

**Built for several shops**
- Companies, branches, roles and permissions, and an audit trail of every change.
- A web back office that works on any modern browser.

## Compliance by design

| RRA requirement | How the system meets it |
|---|---|
| Every receipt signed by the VSDC | A sale is never printed until the VSDC has signed it |
| Receipts cannot be altered | Signed invoices are locked in the database; corrections are refunds |
| Receipt types NS, NR, CS, CR, TS, TR, PS | All supported, with the required banners and counters |
| 24-hour rule | Warning at 20 hours, sales blocked at 24 hours without contact with RRA |
| Electronic journal | Hash-chained, append-only, verifiable and exportable |
| Stock reported to RRA | Stock in/out and remaining quantity, in order, with retries |
| Test coverage | 28 automated certification tests (T01 to T28) with evidence for each |

*The system is developed and tested against a VSDC simulator. Certification by RRA is obtained only after the tests are run on the RRA Test VSDC.*

## Technical summary

Web back office (React), API (Node.js), PostgreSQL, Redis. Runs on a small server with Docker. Connects to the RRA VSDC (Tomcat) over the local network.

**Contact:** [COMPANY] · [PHONE] · [EMAIL] · [ADDRESS]
