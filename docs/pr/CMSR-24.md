# CMSR-24 User management and RRA sync

## What was built

**Backend (`apps/api`)**
- Migration `20261201050000_user_rra_sync`: `User.phone` (varchar 20), `User.mustChangePassword` (default false), `User.syncedToRraAt`. `email` and `roleId` already existed (CMSR-22/23).
- `modules/users/users.sync.ts`: maps a user to the `/branches/saveBrancheUsers` body and queues it with `outbox.enqueue(tx, …)` **in the same transaction** as the change (`sourceType: 'USER'`, `sourceId: user.id`).
  - Mapping: `userId`=username, `userNm`=fullName, `pwd`=stored argon2id hash (never the plain password), `adrs`=null, `cntc`=phone, `authCd`=role name, `remark`=null, `useYn`=active ? Y : N, `regr*`/`modr*`=acting user. The worker adds `tin` and `bhfId` from the device.
  - One row per branch of the user that has an initialized, active device.
- `modules/users/users.onSent.ts`: the onSent handler. It sets `syncedToRraAt` once no message of the user is left to send. The worker registers it (`registerOnSent('USER', markUserSyncedToRra)` in `apps/worker/src/index.ts`, through `@cmsr/api/jobs`).
- Routes (all `users.manage`; GETs also `audit.view`; every mutation is audited):
  - `GET /users?q=&roleId=&active=&status=&page=&pageSize=`: `q` matches username, full name, phone or email. `search` still works as the older name for `q`.
  - `POST /users`, `PUT /users/:id`: phone and email added. A full name is now required, because it is sent as `userNm`.
  - `POST /users/:id/reset-password` (replaces `POST /users/:id/password`): generates a 10-character temporary password and returns it once with `Cache-Control: no-store`. It also sets `mustChangePassword`, unlocks the account, revokes refresh tokens and queues the new hash for RRA.
  - `PUT /users/:id/pin` is unchanged. A PIN is not part of the RRA payload, so it queues nothing.
  - New `POST /auth/password/change` (signed-in user): clears `mustChangePassword` and queues the new hash. `GET /auth/me` and the login response now include `mustChangePassword`. A password reset by email also queues the new hash and clears the flag.
- `UserDto` now carries `phone`, `email`, `mustChangePassword`, `syncedToRraAt` and `rraSync`: SYNCED, PENDING, FAILED (a DEAD row with no later SENT row on that device) or NOT_SYNCED.
- Guards (409): `CANNOT_DEACTIVATE_SELF` (was 422) and `LAST_ADMIN`. New 409 `EMAIL_TAKEN`.
- OpenAPI updated for every changed route.

**Shared (`packages/shared`)**
- `usernameSchema` now allows at most 20 characters (`USERNAME_MAX`), because RRA's `userId` holds 20. This also applies to self sign-up.
- New `phone` and optional `email` fields; `changePasswordSchema`; `USER_RRA_SYNC`; `ResetPasswordResultDto`. `resetPasswordSchema` was removed.

**Back office (Settings > Users)**
- The table has a new **RRA sync** column. The badge's tooltip shows the sync time or what to do. A "Must change password" hint appears under Status. Search now covers phone and email.
- Create/edit form: phone and email fields, a required full name, and the username input limited to 20 characters. USERNAME_TAKEN and EMAIL_TAKEN errors are shown on their fields.
- Reset password: you confirm first, then the temporary password is shown once with a Copy button. It is kept only in the dialog's state.
- New `ChangePasswordPage`: shown after sign-in while `mustChangePassword` is true.
- `Badge` gained a `red` tone.

## Acceptance criteria
- [x] **A new user reaches RRA with resultCd 000 (via the outbox).** `users.sync.test.ts` creates a user, runs `processDeviceOutbox` against the fake VSDC, and asserts the exact body the VSDC received (with tin/bhfId), row status SENT, `rraSync: SYNCED` and `syncedToRraAt` set. Another test asserts the exact payload with `toStrictEqual`.
- [x] **A deactivated user sends useYn = N.** Tested. A branch the user was removed from also receives `useYn: N`, and the user row is never deleted.
- [x] **Usernames are limited to 20 characters.** A 21-character username → 400; 20 characters → 201.

Other tests: last-Admin protection and self-deactivation (409); validation errors (username, password, PIN, phone, full name); EMAIL_TAKEN; the outbox row rolls back with a failed create; temporary password → forced change → sign in with the new password; generated passwords always pass `passwordSchema`; tenant isolation for `reset-password`.

`pnpm lint && pnpm typecheck && pnpm test`: api 148, worker 8, shared 24, backoffice 4, pos 4. Back-office build OK.
Under a busy machine two older timing tests failed (the CMSR-26 item-class p95 < 300 ms test, and the VSDC health test with a Redis "Command timed out"). Both pass when run alone and in a clean full api run.

## Migrations
- `20261201050000_user_rra_sync` (additive). Applied to `erp_cmsr` (dev) and `erp_cmsr_rra_preview`.

## New env variables
None.

## Screenshots
Checked in the browser at 1366×768 against `erp_cmsr_rra_preview` (api-3003 + backoffice-5177):
- the users table with the RRA sync column
- creating a user (Pending)
- the one-time temporary password dialog
- the forced "Choose a new password" screen, then the dashboard

Add the screenshots to the PR.

## Decisions (please review)
- **`pwd` = argon2id hash.** The issue says to confirm with RRA what they expect. The field is CHAR 255 and an argon2id hash is about 97 characters. **Open question for RRA.**
- **`regr*` = acting user.** Like the spec example, `regrId`/`regrNm` and `modrId`/`modrNm` are both the user making the change. We do not store who first registered an account.
- **One message per branch device.** A user can work in several branches. Each branch with an initialized device gets its own message, because the worker sends the device's `bhfId`. A branch without an initialized device is skipped and the badge shows NOT_SYNCED. Nothing re-sends existing users after a device is initialized later; that should come with a "push all users" action (not in this step).
- **Removed branch → useYn N** (safer for compliance: RRA never keeps an active account that no longer works there).
- **Every change re-sends the full account,** including a password reset or change, because `pwd` changes. A PIN change is not sent.
- **Email entered by an administrator counts as verified,** so staff are not asked for an email code at sign-in.
- **`mustChangePassword` is enforced by the back office only.** The API still accepts other requests from such a user. The POS (step 34) should show the same screen.
- **Username stays lower-case** (`[a-z0-9._-]`; the prompt's regex also allows capitals). Sign-in has always been case-insensitive. Existing usernames were all 20 characters or fewer.
- **Create/edit is still a modal dialog,** not a drawer. It is the existing component in this screen, and adding a drawer component felt like scope creep.

## Left out
- Re-sending all users after device initialization, and a bulk "push users to RRA" action: not in any step yet.
- `994` duplicate handling in the outbox (CMSR-31 open point).
