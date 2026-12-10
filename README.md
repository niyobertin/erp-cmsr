# ERP-CMSR

CMSR ERP infrastructure and application shells. This repository currently contains only CMSR-18 foundations; business modules arrive in their assigned steps.

## Run locally

1. Install dependencies: `pnpm install`.
2. Optionally copy `.env.example` to `.env` for host-based development and replace development secrets as appropriate. Compose uses safe local defaults from `.env.example`.
3. Generate Prisma Client: `pnpm prisma:generate`.
4. Start the stack: `docker compose up --build`.

The reverse proxy serves the back office at `http://localhost:8080/`, POS at `http://localhost:8080/pos/`, and API at `http://localhost:8080/api/v1/health`.

For host development, run `pnpm dev`, and in another terminal run the background worker with `pnpm --filter @cmsr/api worker`. The worker handles VSDC health checks, outbox delivery to RRA, RRA syncs and proforma expiry. Without it, tills go BLOCKED 3 minutes after the last successful health check. Before submitting changes run `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Database

Apply the initial empty schema migration with `pnpm prisma:migrate`. In Docker the API runs `prisma migrate deploy` before starting. The schema deliberately contains no business models until their respective CMSR steps.
