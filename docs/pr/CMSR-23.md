# CMSR-23 Roles, permissions and branch scope

## What was built

**Backend (`apps/api`)**
- Models `Role`, `Permission`, `RolePermission`, `UserBranch`; `User.roleId` is now a UUID foreign key to `Role`.
- Idempotent seed (`pnpm db:seed`): 18 permission codes and 6 default roles with the §8 matrix. Re-running it never removes edits; only Admin is re-synced to "all codes".
- `requirePermission(...codes)`: 403 `FORBIDDEN` unless the user's role holds **any** listed code. Role permissions are cached in memory for 60 s and invalidated on role change. Unknown codes throw when the route is defined.
- `branchScope`: takes `x-branch-id` (or the token's `activeBranchId`), checks `UserBranch`, sets `req.branchId`; 403 `BRANCH_FORBIDDEN` / `BRANCH_REQUIRED`, 400 `BRANCH_INVALID`.
- `readOnlyForAuditor` (global, after `requireAuth`): any non-GET request from the Auditor role → 403 `READ_ONLY_ROLE`.
- `requireAuth` now loads role and branches from the DB on every request, so role or branch changes apply immediately.
- Routes, all `settings.manage` and audited: `GET /roles`, `POST /roles`, `PUT /roles/:id`, `GET /permissions`.
  - The Admin role cannot be edited (409 `ROLE_LOCKED`), so nobody can lock themselves out.
  - Default roles cannot be renamed (409 `SYSTEM_ROLE_RENAME`).
- `GET /auth/me` returns `permissions`, `roleName`, `branchIds` and `activeBranchId`.
- `listRoutes(app)` walks the Express 5 router stack (including router-level guards) for the coverage test.

**Shared (`packages/shared`)**
- `permissions.ts`: `PERMISSIONS`, `PermissionCode`, descriptions, areas, the default matrix, `hasAnyPermission`.
- `roles.ts`, `auth.ts`: zod schemas used by both API and back office.
- `@cmsr/shared/react`: `PermissionProvider`, `usePermission(code)`, `<Can permission>`.
- `createApiClient` now supports POST/PUT/PATCH/DELETE, a Bearer token, `x-branch-id`, and refresh-on-401.

**Back office (`apps/backoffice`)**
- Sign-in page (react-hook-form + shared zod schema). The session is restored from the refresh cookie.
- Layout with a sidebar whose menus are hidden by `<Can>`, and a top bar with a branch switcher (allowed branches only) that sets `x-branch-id` and refetches.
- Settings > Roles:
  - list of roles
  - create a role
  - permission matrix editor (checkboxes grouped by area)
  - audit trail link, shown only with `audit.view`
- English labels in `src/i18n/en.ts`.

## Acceptance criteria
- [x] **Cashier cannot refund or adjust stock (403).** `permissions.test.ts`: "lets a cashier sell but not refund or adjust stock".
- [x] **Training mode reachable only via its own permission/menu (RRA #42).** Training is guarded only by `sales.training`; a role with `sales.create` alone gets 403. Covered by `permissions.test.ts` and `packages/shared/src/permissions.test.ts`. The training menu itself arrives with the POS step and must use `<Can permission={PERMISSIONS.SALES_TRAINING}>`.
- [x] **Auditor is read-only everywhere.** Global `readOnlyForAuditor`; tested for POST/PUT/PATCH/DELETE, including a write the role otherwise has permission for.
- [x] **Route-coverage test.** `src/routeCoverage.test.ts` fails if any `/api/v1` route except `/auth/*` and `/health` lacks `requirePermission`. Mutation-checked: removing the guard from `GET /permissions` makes it fail and name the route.

Tests: cashier refund → 403 ✔, auditor POST → 403 ✔, branch outside UserBranch → 403 ✔, route coverage ✔. 26 API tests and 12 shared tests in total.

## Migrations
- `20261130072347_roles_permissions`: creates `Role`, `Permission`, `RolePermission`, `UserBranch`. It converts `User.roleId` from TEXT to UUID **in place** (Prisma generated a drop-and-recreate). Any leftover placeholder value is cleared, because no Role table existed before this step.

## New environment variables
- `TEST_DATABASE_URL` (tests only, default `postgresql://erp:erp@localhost:5432/erp_cmsr_test`). The test run creates the database if needed, migrates it and seeds it. CI sets it to the service database.
- `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_BRANCH_ID` (development only, optional). They create an Admin user during `pnpm db:seed`. The seed refuses them in production.
- Front end: `API_PROXY_TARGET` for the Vite dev proxy (Compose sets `http://api:3000`).

## Decisions (fiscal-safe choices)
- **Accountant** gets `accounting.manage` and `reports.all`, but **not `reports.xz`**. The Z report closes the fiscal day at the till; the matrix line "accounting, reports" is ambiguous here.
- **Cashier** holds `reports.xz` for the **X report only**. A single code cannot express "X but not Z", so the reports step (which owns the X/Z endpoints) must enforce that Z is not available to Cashier.
- **Auditor** gets `audit.view` and `reports.all`. The convention for GET routes is `requirePermission(<domain code>, PERMISSIONS.AUDIT_VIEW)`, so auditors can read everything. This is documented in AGENTS.md.

## Left out / depends on other steps
- **`/audit/logs`** (task item 6): STEP 02 delivered the `AuditLog` table and `audit()` middleware but **no `/audit/logs` route**, so there was no placeholder to replace. When that route is built it must use `requirePermission(PERMISSIONS.AUDIT_VIEW)`; the route-coverage test will flag it otherwise. The back office has a placeholder page at `/audit-logs`.
- **STEP 02 `listRoutes`** did not exist. It was written here in `src/lib/listRoutes.ts`.
- **Branch names:** there is no `Branch` model yet, so the switcher shows `Branch <id prefix>`. `UserBranch.branchId` becomes a foreign key when branches arrive.
- **Assigning roles and branches to users** (`users.manage` screens) is a later step. For now, use the seed or the database.
- Login rate limiting (`express-rate-limit`) is still not wired in (STEP 03 follow-up).

## Screenshots
Checked in the browser against the dev database:
- Admin sees Settings > Roles with the 6 default roles; the Cashier editor shows the matrix with its name locked.
- Creating "Supervisor" and editing its permissions both saved, and each wrote an audit row with before/after.
- Switching branch refetches with the new `x-branch-id`.
- Cashier sees no Settings menu, and `/settings/roles` shows "You do not have permission to view this page."
