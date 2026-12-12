# CMSR-30 VSDC health monitor and status banner

RRA #16, #22 · Test T11 · Depends on STEP 07 (CMSR-28) and STEP 08 (CMSR-29)

## What was built

**Worker (`apps/worker`)**
- Repeatable BullMQ job `vsdc-health` (job scheduler). It runs every `VSDC_HEALTH_INTERVAL_MS` (default 60 s) and checks every active, initialized device whose branch is active.
- Health call: `POST /code/selectCodes` with `lastReqDt = now` (answers `001`), 5 s timeout (`VSDC_HEALTH_TIMEOUT_MS`). Result `000`/`001` counts as healthy. A timeout, network error, non-2xx response or any other result code counts as a failure.
- On success: `Device.lastHealthOkAt = now` and the failure count resets to 0.
- On failure: re-checks after `VSDC_HEALTH_RETRY_MS` (default 5 s), up to 3 consecutive failures, so a stopped VSDC reaches BLOCKED in a single run instead of three.
- Consecutive failures, status, `since` and `checkedAt` are kept in the Redis hash `vsdc:health:<deviceId>`. Each status change is published on the Redis channel `vsdc.status`.
- The worker loads `apps/api/.env` and then the root `.env`, in the same order as the API, so it uses the same database. The `worker` launch config no longer sources the root `.env`. A `worker-fast` config (15 s interval, 2 s retry) exists for demos.

**Shared (`packages/shared`)**
- `vsdcHealth.ts`: `VSDC_STATUSES`, `VSDC_HEALTH` constants (thresholds, channel, namespace, Redis key, room), `computeVsdcStatus()` and `VsdcHealthDto`.
  - OK: the last check succeeded.
  - DEGRADED: 1–2 consecutive failures.
  - BLOCKED: 3 or more failures, or `lastHealthOkAt` is missing or older than 3 minutes. A stopped worker therefore blocks sales instead of letting tills keep selling.
- `@cmsr/shared/react` `useVsdcStatus({ api, getAccessToken, enabled, branchId })` starts with a GET, then listens for socket.io `vsdc.status` pushes. It also re-reads every 30 s and on reconnect. It reads a fresh token on every socket (re)connect.

**API (`apps/api`)**
- `GET /api/v1/vsdc/health?deviceId=` → `{ deviceId, branchId, status, lastOkAt, failures, since, checkedAt }`.
  - Without `deviceId`, it uses the active branch's initialized device.
  - Permission: `sales.create` | `settings.manage` | `audit.view`.
  - Devices of branches the user isn't assigned to return 404.
  - Documented in OpenAPI.
- `requireVsdcAvailable` middleware returns 423 `VSDC_BLOCKED` while BLOCKED. Attach it after `requireInitializedDevice` on every receipt-issuing route (NS/NR/CS/CR/TS/TR/PS) as they are built.
- socket.io on the API server:
  - Namespace `/events`, authenticated with the access token (`auth: { token }`); bad tokens get `UNAUTHORIZED`.
  - Each socket joins one room per assigned branch (`branch:<id>`).
  - The Redis subscriber relays worker messages as the `vsdc.status` event.
  - `server.ts` now creates the HTTP server explicitly.
- If Redis is down, the status falls back to `lastHealthOkAt` from the database, because commands time out after 1 s.
- Also fixed: `pino-http` logged the `Authorization` header and cookies. They are now redacted, as AGENTS.md requires.

**Back office:** a pill in the top bar (green OK / amber Degraded / red Blocked, plus "since HH:MM", with details in the tooltip). It is hidden when the branch has no initialized device or the user lacks the permission.

**POS:**
- A full-width banner shows when the status is DEGRADED (amber, sales continue) or BLOCKED (red).
- The Pay button is disabled, with the reason shown, while BLOCKED or when the branch has no initialized device.
- A branch picker sends `x-branch-id`.
- Until the till's own sign-in (CMSR-49) exists, the POS reuses the back-office session through the refresh cookie.
- Both Vite dev servers proxy `/socket.io` with WebSocket support.

## Tests
- Worker `vsdcHealth.test.ts`, against a stand-in VSDC:
  - Stopped → DEGRADED, then BLOCKED within 3 checks in one run, with both changes published.
  - Still down → 1 check per run and nothing new published.
  - Recovers → OK and `lastHealthOkAt` stamped.
  - The `selectCodes` timestamp format is correct.
- API `vsdc.test.ts`:
  - OK / DEGRADED / BLOCKED from the Redis failure count.
  - BLOCKED when the last success is older than 3 minutes.
  - Branch isolation.
  - The middleware returns 423 `VSDC_BLOCKED`, then lets receipts through again once DEGRADED or OK.
  - The socket relay delivers `vsdc.status` to the branch room and refuses bad tokens.
- POS `VsdcBanner.test.tsx`: banner and Pay state for OK, DEGRADED, BLOCKED and no device.

## Manual check (T11), 30 Nov 2026
- Worker at a 15 s interval with a 2 s retry, back office signed in as `admin` on Head office 00.
- Stopped the VSDC mock at 20:25:48. Redis showed BLOCKED (3 failures) at 20:26:06, and the back-office pill turned red without a reload.
- Restarted the mock: the device was OK again at 20:30:17 on the next check, with `lastHealthOkAt` updated.
- POS on Head office 00: stopped the mock at 20:45:22. The red banner appeared without a reload and Pay was disabled with the reason, once the status was BLOCKED at 20:45:37. After the mock restarted, the status was OK at 20:46:03, the banner disappeared and Pay was enabled again.
- POS on Kimironko 01, which has no device: Pay is disabled with "this branch has no initialized VSDC device".

## Known limits
- **Detection time:** with the 60 s interval in the issue, a stopped VSDC that refuses connections is BLOCKED about 10 s into the next run, so roughly 70 s at worst. A VSDC that hangs takes up to about 85 s, because each check waits the full 5 s timeout. Keeping "within 60 s" for every case needs `VSDC_HEALTH_INTERVAL_MS` of about 45 s or less.
- ~~STEP 07 not built~~ **Fixed (see the 10 Dec update):** the health job now pings through the typed `VsdcClient` (CMSR-28) with no retries inside one ping.
- ~~No receipt routes yet~~ **Fixed:** `requireVsdcAvailable` guards the NS/NR/CS/training/proforma routes since steps 33–39.
- **Token expiry:** sockets authenticate at connect time only, so an open socket stays connected after its token expires. It only receives status events for its branches.

## Update (10 Dec 2026): worker restored

The worker described above was not in the repository: `apps/worker` and `infra/` are missing from every commit. Nothing updated `lastHealthOkAt`, so every till went BLOCKED 3 minutes after device initialization, and outbox rows were never sent.

- `api/src/worker/health.ts`: `checkDevice()` / `checkAllDevices()`. It pings `/code/selectCodes` with `lastReqDt = now` (000/001 = healthy) through the typed `VsdcClient`, with no retries inside one ping. It retries up to the block threshold in the same run, after which it checks once per run. It stores the failure count, status, since and checkedAt in Redis, stamps `Device.lastHealthOkAt`, and publishes status changes on `vsdc.status`.
- `api/src/worker/index.ts` (`pnpm --filter @cmsr/api worker`) runs:
  - health checks every `VSDC_HEALTH_INTERVAL_MS` (default 45 s)
  - outbox delivery every `OUTBOX_POLL_MS` (with on-sent / on-dead handlers and dead-row notifications)
  - the `rra-sync` BullMQ queue, plus daily codes / item-class syncs
  - hourly notices and branch syncs
  - proforma expiry after each Kigali midnight
- Tests (`api/src/worker/health.test.ts`, real Redis, fake VSDC):
  - 001 is healthy and stamps `lastHealthOkAt`.
  - A stopped VSDC is BLOCKED after 3 checks in one run, and a sale gets 423 `VSDC_BLOCKED`.
  - While still down, the device is checked once per run and nothing is published.
  - Recovery gives OK and sales work again.
  - An error result code is retried in the same run.
- Smoke run against the development mock and a seeded database: the worker started, the device went OK in Redis, and the outbox loop picked up the queued stock rows.

Detection time with the 45 s default: a refused connection is BLOCKED within about 45 s plus the retries. A hanging VSDC adds up to 3 × 5 s of timeouts, about 60 s in total.
