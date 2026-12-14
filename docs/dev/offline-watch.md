# 24-hour offline watch (CMSR-33, Test T27)

The local VSDC being reachable (CMSR-30) is not the same as the VSDC computer being connected to RRA. The VSDC stops issuing
receipt numbers after 24 hours without a connection to RRA, so the CIS tracks that second link.

- **Contact**: `Device.lastRraContactAt`, written by `recordRraContact()` (`lib/rraContact.ts`), the only place that updates it.
  Every successful (000/001) VSDC answer counts, because those calls are relayed to RRA: health pings, outbox deliveries,
  RRA syncs and receipt signing all go through `VsdcClient`, which calls one hook (`installRraContactHook()`, started by the API
  and the worker). Writes are throttled to one per minute per device; a device initialization also counts as contact.
- **Warning**: the worker's `offline-watch` job (every 15 minutes) warns from `OFFLINE_WARN_HOURS` (default 20 h) without
  contact: an email to the company's active Admins and Managers, repeated every 2 hours (not on every run), and the new status over
  the socket (`vsdc.status`). `GET /vsdc/health` now also returns `lastRraContactAt`, `hoursSinceRraContact`, `offlineWarning`,
  `hoursUntilBlock` and `salesBlockedReason`.
- **Block**: at `VSDC_OFFLINE_MAX_HOURS` (24 h), or at once when a receipt is refused with an offline-limit result code
  (`VSDC_OFFLINE_LIMIT_CODES`, default `921`), `Device.salesBlockedReason = 'RRA_OFFLINE_24H'`. `requireVsdcAvailable` then
  answers **423 `VSDC_OFFLINE_LIMIT`** on every receipt route (NS, NR, CS, CR, TS, TR, PS) until RRA answers again; the next
  successful answer lifts the block and the warning by itself.
- **Screens**: an amber banner from 20 h with the time left ("Sales will be blocked in 2 h 30 min"), a red banner when blocked
  (above every page and in the till, where payment is disabled with the reason), and Settings › Devices shows the last RRA contact.

Open point for RRA (TODO): spec v1.0.5 does not name the result code the Test VSDC returns for the offline limit. `921` (sales data
cannot be received) is the closest; set `VSDC_OFFLINE_LIMIT_CODES` once the real code is confirmed. The time-based block at 24 h
works regardless of the code.
