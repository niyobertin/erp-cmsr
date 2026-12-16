# RRA certification matrix T01–T28

Status on 12 Dec 2026. **Partly out of date:** T20, T21, T24, T26 and T27 have since been built and all 32 certification tests pass against the simulator (16 Dec); see [readiness-review-2026-12-16.md](readiness-review-2026-12-16.md). The evidence columns were re-checked against the code on that date; the ticket icons were last read from Jira on 10 Dec (Jira write access is unavailable in this environment), so a row marked ⏳ can still be code-complete and waiting for its Jira transition.

**Source of the T-numbers.** The T01–T28 test definitions are **not in the repository**: `docs/rra/RRA_VSDC_Application_Extracted_Tables.pdf` holds only the 75-row compliance table. Each test's subject below comes from the Jira issue that names it ("Test: Tnn"). Get the official T01–T28 list from RRA, or from the build guide CMSR-83 refers to, and check this mapping against it.

**Evidence columns:**
- **Fake VSDC** = API end-to-end tests whose VSDC answers are scripted per test. These tests assert the exact request JSON.
- **Simulator** = the stateful VSDC simulator over HTTP (`api/src/test/harness/simulator.e2e.test.ts`), plus the manual `pnpm harness` run.
- **Official runtime** = the RRA VSDC WAR. It has not been run for any test, because the WAR and the approved test credentials are not available.

| Test | Subject (from Jira) | RRA rows | Ticket | Automated evidence | Fake VSDC | Simulator | Official runtime | Manual / RRA review |
|---|---|---|---|---|---|---|---|---|
| T01 | Device initialization | #58 | CMSR-29 ✅ | `device/device.test.ts`; harness "initializes the device…" | pass | pass | not run | Init with RRA-approved TIN/bhfId/serial |
| T02 | Codes + item classes sync | #59, #61 | CMSR-25, 26 ✅ | `rra/codes.test.ts`, `rra/itemClasses.test.ts`; harness sync | pass | pass | not run | — |
| T03 | Item codes + saveItems | #27, #60, #63 | CMSR-34, 35 ✅ | `items/items.test.ts`, `items/items.sync.test.ts`; `vsdc-mock/app.test.ts` items | pass | simulator unit only | not run | — |
| T04 | Restore items (selectItems) | #64 | CMSR-35 ✅ | `items/items.sync.test.ts` | pass | simulator unit only | not run | — |
| T05 | Customer TIN lookup | #62 | CMSR-38 ✅ | `customers/customers.test.ts` | pass | simulator unit only | not run | — |
| T06, T07 | Normal sale NS | #8, #14–#16, #69 | CMSR-50 ✅ | `sales/sales.test.ts` (exact JSON, refusal, no answer → recovery); harness NS + lost-response recovery | pass | pass | not run | Printed receipt vs CIS spec layout |
| T08 | Purchase code, client identification | #35, #37 | CMSR-39 ✅ | `sales/clientRules.test.ts`, `sales/sales.test.ts` (882); `vsdc-mock/app.test.ts` 881–884 | pass | simulator unit only | not run | — |
| T09 | Split payments | #26 | CMSR-69 🔍 | `sales/sales.test.ts` (cash + mobile money on one invoice, exact saveSales payments); `cash/cash.test.ts` (each tender in the shift reconciliation) | pass | — | not run | — |
| T10 | Block sales above stock | #53 | CMSR-45 ✅ | `sales/stockCheck.test.ts`, `sales/sales.test.ts` | pass | — | not run | — |
| T11 | VSDC down blocks every receipt type | #16, #22 | CMSR-30 🔍 | `worker/health.test.ts`, `vsdc/vsdc.test.ts`; harness "outage blocks receipts" | pass | pass | not run | Stop the official VSDC, watch the POS turn blocked in ≤ 60 s |
| T12, T13 | Normal refund NR | #9, #28, #56, #57 | CMSR-51 🔍 | `sales/refund.test.ts`; harness NR | pass | pass | not run | Printed refund: minus signs, reference |
| T14 | Approved invoices locked | #28 | CMSR-56 ✅ | `sales/invoiceLock.test.ts` | pass (DB trigger) | — | not run | — |
| T15 | Copy receipts CS/CR | #10, #29, #30, #40, #54, #55 | CMSR-52 ✅ | `sales/copy.test.ts`; harness CS | pass | pass | not run | Printed COPY banner |
| T16 | Training TS/TR | #11, #41, #42 | CMSR-53 ✅ | `sales/training.test.ts`; harness TS | pass | pass | not run | — |
| T17 | Proforma PS | #12, #43 | CMSR-54 🔍 | `sales/proforma.test.ts`; harness PS | pass | pass | not run | A4 PDF review |
| T18 | Receipt layouts (all labels) | #17, #18, #32–#36, #46, #48, #49, #52 | CMSR-58 ✅ | `receipt-renderer/src/*.test.ts` (golden files) | pass | — | not run | **Real 80 mm printer and A4/A5 printouts** |
| T19 | Electronic journal | #44 | CMSR-81 ✅ | `journal/journal.test.ts` | pass | — | not run | — |
| T20 | X and Z reports | #20 | CMSR-76 ⏳ | — | — | — | — | Not built |
| T21 | PLU report | #24 | CMSR-77 ⏳ | — | — | — | — | Not built |
| T22 | Incoming purchases (accept/reject) | #70, #71, #74 | CMSR-62 🔍 | `purchases/purchases.test.ts` (pull once, accept with savePurchases 02 and stock in, reject with 04); simulator serves `selectTrnsPurchaseSales` / `savePurchases` | pass | simulator unit only | not run | Rejected-purchase status code to confirm with RRA |
| T23 | Manual purchases + returns | — | CMSR-63 🔍 | `purchases/manual.test.ts` (manual purchase, return, over-return refused, concurrent returns, idempotent replay) | pass | simulator unit only | not run | Reduce AP with the CMSR-71 journal entry |
| T24 | Imports (request date, approve/cancel) | #66–#68, #74 | CMSR-66, 67 ⏳ | simulator serves `selectImportItems` / `updateImportItems` | — | simulator unit only | — | Not built |
| T25 | Stock sync (I/O then master) | #72–#74 | CMSR-43 ✅ | `stock/stock.test.ts`, `lib/outbox/outbox.test.ts`; harness "reports stock in order" | pass | pass | not run | — |
| T26 | Detailed reports + VAT | #25 | CMSR-78 ⏳ | — | — | — | — | Not built |
| T27 | 24 h offline | — | CMSR-33 ⏳ | partial: unanswered-receipt recovery and counter-order guard (`sales/sales.test.ts`, harness) | partial | partial | — | 20 h warning and 24 h block not built |
| T28 | Notices | #65 | CMSR-27 ✅ | `rra-data/rraData.test.ts` | pass | simulator unit only | not run | — |

✅ Done in Jira and evidenced · 🔍 In Review · ⏳ To Do

**Totals.**
- **Automated against the fake VSDC:** 23 of 28 subjects (T09, T22 and T23 added: code and tests exist; Jira transition pending).
- **End to end against the simulator:** 10 (T01, T02, T06/T07, T11, T12/T13, T15, T16, T17, T25).
- **On the official runtime:** 0.
- **Not built:** T20, T21, T24, T26, T27 (T27 is partial: unanswered-receipt recovery and counter order exist; the 20 h warning and 24 h block do not).
