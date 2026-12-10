# VSDC simulator and test harness

The simulator (`api/src/vsdc-mock/`) is a **synthetic, stateful stand-in for the RRA VSDC**, for development and automated tests. It is not a fiscal device. Its signatures, identifiers and fixture data are made up and valid only against it.

## Run it

| What | Command |
|---|---|
| Whole stack locally (API + worker + simulator, isolated `erp_cmsr_harness` DB, demo data) | `pnpm harness` |
| Then the back office against it | `API_PROXY_TARGET=http://localhost:3200 pnpm --filter @cmsr/backoffice dev` |
| Simulator only | `pnpm --filter @cmsr/api dev:vsdc-mock` (port 8089, `VSDC_MOCK_PORT`) |
| Docker (not run in this environment: Docker was not available) | `docker compose --profile harness up --build api-harness worker-harness` |
| Automated tests (simulator, end-to-end harness, guard) | `pnpm --filter @cmsr/api exec vitest run src/vsdc-mock src/test/harness` |

`pnpm harness` needs local Postgres and Redis. It does the following:
- Creates and migrates the harness database, then seeds the demo company. Set `HARNESS_SEED=0` to skip the seed.
- Starts the simulator on 8189, the API on 3200 and the worker.
- Keeps simulator state in `api/.vsdc-sim-<db>.json`, so initialized devices survive restarts. Delete the file together with the database to start clean.

**Guard.** Tests and the harness refuse to run unless:
- the database is on a local or compose host and its name contains `test` or `harness`
- the VSDC URL is a local or compose host
- neither `NODE_ENV` nor `VSDC_MODE` is `production`

The guard lives in `api/src/test/harness/guard.ts`.

## What it models

All 20 endpoints of the typed client, with the RRA response envelope `{ resultCd, resultMsg, resultDt, data }` and the spec's data shapes:
- **Lists:** `clsList[].dtlList[]`, `itemClsList`, `custList`, `bhfList`, `noticeList`, `itemList`, `saleList`, `stockList`.

State per device (TIN + bhfId):
- **Initialization:** `sdcId`, `mrcNo` and `lastSaleInvcNo`.
- **Receipt counters:** one per type (`salesTyCd` + `rcptTyCd`), plus a total.
- **Signed sales** by `invcNo`.
- **Used purchase codes.**
- **Items, compositions, customers, users, insurances.**
- **Purchases and import statuses.**
- **Stock:** movements by `sarNo` and remaining quantities.
- **Transfers:** `selectStockItems` shows another branch's sarTyCd 13 movements addressed to this branch.

Checks on `saveSales`:
- Field types and formats.
- `totItemCnt` = number of items.
- Item totals add up to `totAmt`.
- Per tax type, the items' `taxblAmt` adds up to the header's `taxblAmtX`, and `taxAmtX = round2(taxblAmtX × rate / (100 + rate))`.
- Header totals add up.
- A refund has an `orgInvcNo`.
- Result codes:
  - 881 when a normal sale to a TIN has no purchase code
  - 882 for an invalid purchase code
  - 883 for a reused purchase code
  - 884 for a discarded taxpayer

## Failure controls

| Control | Effect |
|---|---|
| header `x-mock-result: 921` | answers that code, no state change |
| header `x-mock-delay: 15000` | waits (the CIS times out) |
| header `x-mock-down: 1` | closes the connection, no state change |
| header `x-mock-lose-response: 1` | **processes the request, then closes the connection** (the VSDC signed, the CIS never heard) |
| `POST /__sim/scenarios {path, mode, resultCd?, delayMs?, times}` | the same for the next `times` calls |
| `GET /__sim/requests[?path=]`, `GET /__sim/state`, `POST /__sim/reset` | inspection |

## ASSUMPTIONS to verify against the official VSDC runtime

These are not documented in spec v1.0.5. The simulator behaves as follows, and the CIS's recovery depends on the first one:

1. **Re-sending an already signed invoice unchanged** (same `invcNo`, same content in any key order) returns its stored signature with 000. A different invoice with a used `invcNo` returns 994. The CIS's lost-response recovery re-sends the identical stored request. If the real VSDC answers 994 instead, the CIS marks the receipt FAILED, and a manual reconciliation process would be needed.
2. Re-initializing the same serial returns its stored info; another serial for the same TIN/branch returns 902.
3. Fixture reference data counts as registered on 2026-12-01: a sync with a later `lastReqDt` gets 001.
4. Changing an import that is already approved or cancelled returns 994.
5. The exact arithmetic and format checks of the real VSDC are not published. The simulator's checks are the RRA tax formula and simple totals.

## Results kept separately

| | Status (10 Dec 2026) |
|---|---|
| Simulator (automated) | `vsdc-mock/app.test.ts` 14 tests, `test/harness/simulator.e2e.test.ts` 5 tests, plus a manual `pnpm harness` smoke run (init, codes sync, adjustment, health OK, NS signed, 4 stock messages delivered in order) |
| Official VSDC runtime (RRA WAR) | **Not run.** The WAR, test server address and RRA-approved TIN/bhfId/serial are not in the repository |
| Formal RRA certification | **Not started** (CMSR-83, CMSR-84) |
