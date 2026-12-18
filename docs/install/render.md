# Deploying the back end to Render

This sets up the API, the worker, a pretend VSDC for testing, PostgreSQL and Redis from the `render.yaml` at the repository root. There is no front end in it. Everything runs in Frankfurt, because Render services only reach each other inside one region.

**Cost.** Workers and private services have no free plan, and the free database expires after 30 days, so this uses paid plans: roughly the API, worker and pretend VSDC at $7 each, Postgres from $6, Redis $10 and a $0.25 disk (Render's prices, check them when you start). The pretend VSDC is for testing only: remove it for real sales.

## Steps

1. Push the repository to GitHub (the blueprint is on `main`).
2. In Render choose **New > Blueprint**, connect the repository and pick the `main` branch. Render reads `render.yaml` and lists the five things it will create.
3. It asks for the values marked "enter a value". Fill them like this:

   | Name | What to enter |
   |---|---|
   | `CORS_ORIGINS` | The address of your front end, for example `https://erp.example.rw`. If there is none yet, `http://localhost:5173`. |
   | `VSDC_BASE_URL` | `http://placeholder:8089` for now. You fix it in step 6. |
   | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Your email account. The API refuses to start in production without `SMTP_HOST`. Example `MAIL_FROM`: `ERP-CMSR <no-reply@example.rw>`. |

4. Press **Apply**. The first build takes several minutes. The secrets (`JWT_*`, `APP_ENCRYPTION_KEY`) are generated for you.
5. **Keep a copy of `APP_ENCRYPTION_KEY`** (cmsr-api > Environment) outside Render. Without it, backups cannot be read.
6. **Connect the API to the pretend VSDC.** Open `cmsr-vsdc-sim`, copy its internal address from the **Connect** menu (it looks like `cmsr-vsdc-sim-xxxx:8089`; add the port if it is missing), then in `cmsr-api` > Environment set `VSDC_BASE_URL` to `http://` plus that address. Save: the API redeploys. Do the same for the worker if its value did not follow.
7. Open `https://<cmsr-api>.onrender.com/api/v1/health` in a browser: it must answer. (The API documentation page is off in production unless you set `API_DOCS_ENABLED=true`.)
8. Open **cmsr-worker** > Logs: it must say `worker started`. Without it, sales block after three minutes.

## Real VSDC instead of the pretend one

Set `VSDC_MODE` (`test`, then `production`), `VSDC_BASE_URL`, `VSDC_TIN`, `VSDC_BHF_ID` and `VSDC_DEVICE_SERIAL` on **both** `cmsr-api` and `cmsr-worker`, and delete `cmsr-vsdc-sim`. Render must be able to reach that VSDC, and it must never be open to the internet: run it where Render can reach it privately, or use a different host for the whole system. Ask RRA which setup they accept.

## Things to know

- **Sign-in cookies** only work when the front end and the API are on the same site, for example `erp.example.rw` and `api.example.rw`. Add the API's custom domain in `cmsr-api` > Settings.
- **Backups.** The nightly backups need a disk to be kept, and Render gives each service its own: the worker has none here, so they are lost on every restart. Rely on Render's database backups for now (check what your Postgres plan includes) and ask for a worker disk if you need the in-app backups.
- **The pretend VSDC forgets its receipt numbers** whenever it restarts, so numbers start again from 1.
- **Redeploys.** Each push to `main` redeploys. The API's disk means its deploys have a short outage.

## Free plans (to try it out only)

`render.free.yaml` uses only free plans. Pick it in the Blueprint page's **Blueprint Path** field (`render.free.yaml`). It differs from the paid one:

- **No separate worker.** Free plans have none, so the worker runs inside the API's container. If the API sleeps, the worker sleeps with it.
- **The pretend VSDC is a public free web service** (there are no private services). It holds no real data, but anyone can call it. You must set the API's `VSDC_BASE_URL` to its `https://…onrender.com` address after the first deploy (step 6 above, with `https://` and no port).
- **Sleeping.** A free web service stops after 15 minutes without traffic and takes about a minute to start again. While the API sleeps nothing is sent to RRA and sales are blocked within minutes of waking until the health check passes.
- **Limits.** Free Postgres is deleted after 30 days. Free Redis keeps 25 MB in memory only, so queued jobs are lost on a restart. There is no disk, so uploaded files and backups are lost on a restart. The API shares 512 MB of memory with the worker, so it may run out under load. Render may also cap free hours per month across services (check their free plan page).
- Use it to look at the system and run test sales. For real sales, use the paid `render.yaml` or a server of your own.
