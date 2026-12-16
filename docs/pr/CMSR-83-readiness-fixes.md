## What changed
Fixes the 12 blockers and the major findings from the certification readiness review (`docs/certification/readiness-review-2026-12-16.md`).

**Printed documents**
- The original of a sale or refund is handed over once, by print or PDF; after that it is a CS/CR copy.
- PDFs and receipts carry the "not official" warning after the totals, larger titles and a watermark.
- Thermal receipts send the RRA logo. A company without its own logo prints none.

**Fiscal data**
- A receipt signed after a Z report is counted by the next one. One Z per business day.
- Refunds send their own payment method. Supplier refunds are booked as returns.
- An unreadable RRA row no longer moves the request date.

**Rules and reports**
- Buyer mobile is required on sales (setting, on by default).
- Purchase codes on purchases; X/Z PDFs and PLU report completed; request dates corrected.

## Why
The review found the system was not ready for RRA certification.

## For the reviewer
- **Cashiers can no longer sell without a buyer mobile number** unless an admin turns the setting off.
- X/Z PDFs depart from RRA's sample template where the CIS specification asks for more.
- A late-signed sale was sent to RRA with the earlier `rptNo`: confirm with RRA.
- The imports request-date field is back, as optional.
- Finding M5 (several devices per branch) was overstated; no change.
- Old data is not repaired: supplier refunds already booked as purchases, and rows skipped in earlier pulls.

## Checks
Typecheck and lint pass; 781 API tests, the other package tests and 32 certification tests (mock VSDC) pass.
**Not checked:** the running app, a real printer, the RRA Test VSDC. No screenshots of the changed screens.

## Migrations and environment
No migrations. No new environment variables.

## Before submitting to RRA
- Replace `api/assets/invoice/rra-ebm-logo.png` (a generic stamp) with the official RRA logo.
- Settle the open questions in the review report and gather the owner documents.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
