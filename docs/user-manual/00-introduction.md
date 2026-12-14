# ERP-CMSR User Manual

**Certified Invoicing System (CIS) for the RRA VSDC.** Version 1.0.0 (the same version is printed on every receipt and shown in Help > About).

This manual explains every function of the back office and the point of sale (POS), in the order a business uses them. Screenshots are generated from the running application by `scripts/screenshots.mjs`, so they match the current screens.

## What the system does

- Sells goods and services at the till (POS) or as wholesale invoices, and has **every receipt signed by the RRA VSDC** before it is printed.
- Keeps stock, purchases, imports, customers, suppliers, payments and cash up to date, and reports each stock movement to RRA.
- Prints the required reports (X, Z, PLU) and keeps a tamper-evident electronic journal of everything printed.

## Receipt types

| Label | Name | When it is used |
|---|---|---|
| NS | Normal sale | A normal sale |
| NR | Normal refund | Money returned for an NS |
| CS / CR | Copy of a sale / of a refund | Re-printing an existing receipt (marked COPY) |
| TS / TR | Training sale / refund | Practice mode; not a real sale, no stock change |
| PS | Proforma | A signed quotation; no stock change; can become a sale |

## Roles

An administrator gives each user a role. A role is a list of permissions, so a cashier sees the till and sales, a stock keeper sees inventory, and so on. If a menu item is missing, your role does not include it: ask your administrator (Users & Access > Roles).

## Conventions

- Amounts are in Rwandan francs (RWF), with two decimals.
- Dates and times use the Kigali time zone.
- A signed receipt can never be edited. To correct it, issue a **refund**, and to print it again, print a **copy**.
