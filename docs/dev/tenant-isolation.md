# Tenant (company) isolation

Every API read and write is scoped to the caller's company. Added after users reported seeing other
companies' data (2026-11-30). Migration: `apps/api/prisma/migrations/20261201000000_company_scoping`.

## How the caller's company is known

- `User.companyId` is the tenant. `requireAuth` loads it from the database on every request
  (`req.user.companyId`), so a change takes effect immediately; the JWT is not trusted for it.
- `req.user.branchIds` holds only assigned branches **of that company**. A `UserBranch` row that points
  at another company's branch (or a branch that does not exist) grants nothing.
- Services take a `TenantContext` (`apps/api/src/lib/tenant.ts`) and filter every query by `companyId`.
- A record of another company answers **404**, the same as a missing record, so ids of other tenants
  are never confirmed. Writes from a user with no company answer 403 `COMPANY_REQUIRED`; their reads are
  empty.
- `companyId` is null only between self sign-up and `POST /auth/organisation`, or for the dev seed admin
  before the setup wizard's `POST /companies`.

## Decisions

| Data | Scope | Why |
|---|---|---|
| Company | One per user. `GET /companies` returns only the caller's. `POST /companies` only for a user with no company (409 `ORGANISATION_EXISTS` otherwise); the creator joins it. | A user works for one taxpayer. Multi-company groups would need an explicit membership model. |
| Branch, Device | Through `Branch.companyId`. | Already modelled. |
| User | `User.companyId`. Users created by an admin join the admin's company. Role and branches must be the company's. | |
| Role | **Per company.** Each company owns an editable copy of the six default roles (`ensureCompanyRoles`, made when the company is created and by `pnpm db:seed` for existing companies) plus its custom roles. Names are unique per company. Rows with `companyId = null` are the global templates, never listed or editable through the API. | Default roles are editable in the back office; one company editing "Cashier" must not change another's. |
| Settings (`AppSetting`) | **Per company** (`companyId + key`). Existing global values were copied to every company. | Receipt width, default warehouse and the receipt software version are each company's own choice; a global value would let one company change another's. |
| Tax rates (`TaxRate`) | **Global, read-only.** | Tax types A–D are national RRA codes (class 04), identical for every taxpayer, with no write route. |
| Permissions | Global. | A fixed code list from `packages/shared`. |

Usernames and emails stay unique across the whole system because sign-in is by username/email alone,
so "username taken" can reveal that a username exists elsewhere. Accepted.

## Migration backfill (existing data)

- `User.companyId` = the company holding most of the user's assigned branches (ties: oldest company),
  else the first company the user created (audit log). Users with neither stay without a company.
- Every company gets copies of the default roles (with the permissions the shared roles had); users move
  to their company's copy. A custom role goes to the company of most of its holders, else of its creator
  (audit log); holders in other companies get a copy in their own company. Unowned custom roles are hidden.
- A company that no user ends up in (e.g. a second company created by the same admin) is orphaned:
  nobody can see it until an operator sets a user's `companyId` to it.

## Tests

`apps/api/src/tenantIsolation.test.ts` runs two companies side by side and proves neither can see or
change the other's companies, branches, devices, users, roles or settings. Test helpers:
`createTestCompany()` and `createTestUser({ companyId })` in `apps/api/src/test/helpers.ts`.

## For new modules

Business tables carry `companyId` (AGENTS.md §4). Branch data goes through `branchScope` (which now only
accepts the caller's company's branches); company-level data filters by `ctx.companyId`. Look records up
with `findFirst({ where: { id, companyId } })`, never `findUnique({ where: { id } })` alone.
