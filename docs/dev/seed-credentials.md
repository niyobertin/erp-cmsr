# Development seed credentials

> **Development and testing only.** These credentials are public. `pnpm db:seed:demo` refuses to run when `NODE_ENV=production`. Never load demo data into a production database.

## Load the demo data

```bash
pnpm db:seed:demo
```

It runs the base seed (permission codes, the six default roles, tax types A–D) and then adds:

| What           | Value                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company        | DEMO SHOP LTD, TIN `999991130` (VSDC spec sample: works only with the VSDC mock)                                                                                                                               |
| Branches       | `00` Head office, `01` Kimironko shop                                                                                                                                                                          |
| Device         | serial `dvcv1130` on the head office, VSDC `http://localhost:8089` (mock), **not initialized**. Initialize it in _Settings › Company & branches_.                                                              |
| Sale demo data | A generated `Demo Product`, its item class, and development-only RRA code placeholders for tax, country, units, payments and stock movements. RRA sync remains authoritative and replaces missing master data. |

The command can be run again at any time. Each run **resets the six demo users** to the credentials below (password, PIN, role, unlocks the account). Company, branches and device are created once and then left as you changed them.

Start the local VSDC simulator in a separate terminal before initializing the demo device:

```bash
pnpm --filter @cmsr/api dev:vsdc-mock
```

It listens at `http://localhost:8089`, which is the device URL created by the demo seed. This simulator only supplies initialization and empty master-data sync responses; it is not an RRA VSDC and does not sign sales or receipts.

## Logins

Every demo user has the password **`Demo@2026`**. Set `SEED_DEMO_PASSWORD` to use another one.

| Username      | Role        | POS PIN | Branches | What to try                                      |
| ------------- | ----------- | ------- | -------- | ------------------------------------------------ |
| `admin`       | Admin       | `1111`  | 00, 01   | Everything: settings, roles, devices             |
| `manager`     | Manager     | `2222`  | 00, 01   | Everything except settings, users and accounting |
| `cashier`     | Cashier     | `3333`  | 00       | Sales, copies, training, cash, X report          |
| `stockkeeper` | StockKeeper | `4444`  | 00       | Items, purchases, imports, stock                 |
| `accountant`  | Accountant  | `5555`  | 00       | Accounting and reports                           |
| `auditor`     | Auditor     | `6666`  | 00, 01   | Read-only everywhere (any write returns 403)     |

Note: `admin` is the same username as the optional `SEED_ADMIN_USERNAME` default. After `db:seed:demo`, its password is the demo password above.

## Try the first-run setup wizard

The wizard (`/setup`) opens automatically for a user who holds `settings.manage` and has no working branch. To try it, use an empty database and an admin with no branch:

```bash
createdb -U erp erp_cmsr_wizard
DATABASE_URL=postgresql://erp:erp@localhost:5432/erp_cmsr_wizard pnpm --filter @cmsr/api exec prisma migrate deploy
DATABASE_URL=postgresql://erp:erp@localhost:5432/erp_cmsr_wizard SEED_ADMIN_USERNAME=founder SEED_ADMIN_PASSWORD=Demo@2026 SEED_ADMIN_BRANCH_ID= pnpm db:seed
```

Sign in as `founder` / `Demo@2026`. The wizard walks through company → head office (`00`) → device + VSDC initialization. The founder is assigned to the new head office automatically. "Skip setup for now" lasts for the browser tab session; the dashboard keeps a link back to the wizard until a branch exists.

## Self sign-up, email verification and password reset

Anyone can create an account at `/signup` (full name, email, username, password). The new account has no role and no branch.

1. After sign-up, and at every sign-in until it is done, a 6-digit code is emailed. The code is valid 10 minutes, five wrong tries kill it, and a new one can be requested once a minute.
2. Once verified, the user is signed in and lands on **Create your organisation** (company + head-office branch `00`). They become the Admin of that organisation.
3. **Forgot password?** on the sign-in screen emails a reset code to the account's email. Resetting unlocks the account and signs it out everywhere. Users created by an administrator without an email keep using _Users › Reset password_.

Without `SMTP_HOST`, development writes every email as an `.eml` file to `apps/api/.dev-mail/` (open it in any mail app, or read the code in the subject line). Set `SMTP_*` and `MAIL_FROM` in `.env` to send real emails.

## Dashboard demo data

`pnpm --filter @cmsr/api db:seed:demo` also fills each demo branch with business data for the dashboard (`GET /api/v1/dashboard/summary`): 30 items (some low or out of stock), daily sales, purchases and expenses for last month and this month up to now, and cash/bank balances. The figures come from a seeded random generator (`apps/api/src/scripts/demoBusiness.ts`), so each branch differs but every run gives the same pattern.

- A branch that already has sales is skipped. To regenerate it (for example so the dates move into the current month), run `pnpm --filter @cmsr/api db:seed:demo -- --reset-business`.
- To give your own company demo figures too, list its TIN: `DEMO_BUSINESS_TINS=123456789 pnpm --filter @cmsr/api db:seed:demo`. **This writes fake sales into that company: development databases only.**
- Gross profit = approved sales minus their cost of goods sold. FAILED/PENDING invoices never count.
