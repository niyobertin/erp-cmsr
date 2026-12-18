# ERP-CMSR installation guide

For the person who installs the system on the business's server. Version 1.0.0.

## 1. What you need

| Item | Minimum |
|---|---|
| Server | 4 CPU cores, 8 GB RAM, 100 GB SSD, Linux (Ubuntu 22.04 LTS or similar) |
| Software | Docker 24+ with Docker Compose v2 (or Node.js 20, PostgreSQL 16 and Redis 7 installed directly) |
| Network | Fixed address on the shop network, outbound internet for email and RRA, ports below |
| VSDC | The RRA **VSDC** (a Java WAR for Apache Tomcat 9) on the same network, with a TIN, branch id and device serial approved by RRA |
| Printers | Optional 80 mm ESC/POS thermal printers on the network (port 9100) |
| Browser | A current Chrome, Edge or Firefox on the tills |

## 2. Ports

| Port | Used by |
|---|---|
| 5432 | PostgreSQL (keep it private) |
| 6379 | Redis (keep it private) |
| 3000 | API |
| 80, 443 | Back office and API over HTTPS (the web container) |
| 8089 | VSDC simulator (**development only**) |
| 8080 / 8443 | The RRA VSDC on Tomcat (see section 5; give it a port that does not clash) |

Open only the back-office and API ports to the shop network. Never expose PostgreSQL, Redis or the VSDC to the internet.

## 3. Install with Docker Compose

```bash
git clone <repository> erp-cmsr && cd erp-cmsr
cp infra/.env.production.example infra/.env.production   # then fill it in (section 4)
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.production up -d --build
```

This starts PostgreSQL, Redis, the API, the worker and a web server (Caddy) that serves the back office over HTTPS and forwards `/api` to the API. Only ports 80 and 443 are opened. The database is created and upgraded by itself at start.

- **Public domain:** point it at the server and put it in `SITE_ADDRESS`; the certificate is obtained and renewed automatically.
- **Shop network (IP address or `*.local` name):** Caddy signs its own certificate. Copy `/data/caddy/pki/authorities/local/root.crt` out of the `web` container and trust it on every till.

Open `https://<SITE_ADDRESS>`, create the first account on the sign-up page, then create the company: that account becomes its administrator.

The plain `docker compose up` at the repository root is a **development stack** with a VSDC simulator and known secrets. Never use it for real sales.

## 3b. Install on a VPS with Dokploy (for example Hostinger)

1. **Server.** A VPS with Ubuntu 24.04, at least 4 GB of RAM (the images are built on it) and 30 GB of disk. Either pick Hostinger's Dokploy template when creating the VPS, or install on a plain server:

   ```bash
   curl -sSL https://dokploy.com/install.sh | sh
   ```

   Open ports 80, 443 and 3000. The panel is at `http://<server-ip>:3000`; create its administrator account first.
2. **DNS.** Add an `A` record for the address you want (for example `erp.example.rw`) pointing to the server.
3. **Project.** In Dokploy create a project, then a **Docker Compose** service. Source: this GitHub repository, branch `main`. **Compose Path:** `./infra/docker-compose.dokploy.yml`.
4. **Environment tab.** Paste the contents of `infra/.env.production.example`, fill it in and save. `SITE_ADDRESS` is the domain without `https://`.
5. **Domains tab > Add Domain.** Host: your domain. Service: `web`. Port: `80`. Turn HTTPS on with Let's Encrypt.
6. **Deploy.** The first build takes several minutes. Watch the logs until `api` is healthy, then open `https://<your domain>`, sign up and create the company.
7. **Afterwards.** Turn on auto-deploy if every push to `main` should go live. Once the panel has its own HTTPS domain, close port 3000. Keep a copy of `APP_ENCRYPTION_KEY` off the server, and set up a copy of the `backups` volume elsewhere.

**Two things a cloud server cannot do by itself:**

- **Reach the VSDC.** `VSDC_BASE_URL` must answer from the server. Run the RRA VSDC on the same VPS, or connect its computer to the server over a private network (VPN). Never expose the VSDC to the internet. Ask RRA which placement they approve.
- **Reach the shop's network printers.** Printing to port 9100 starts from the server, so it needs that same private network.

## 4. Environment variables

| Variable | Meaning | Example |
|---|---|---|
| `NODE_ENV` | `production` on a live server | `production` |
| `APP_TZ` | Time zone | `Africa/Kigali` |
| `DATABASE_URL` | PostgreSQL connection | `postgresql://erp:***@postgres:5432/erp_cmsr` |
| `REDIS_URL` | Redis connection | `redis://redis:6379/0` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Long random values, different from each other | 64+ random characters |
| `APP_ENCRYPTION_KEY` | 32-byte base64 key that encrypts device keys and backups. **Lose it and the backups cannot be read** | `openssl rand -base64 32` |
| `CORS_ORIGINS` | Addresses the back office is served from | `https://erp.example.rw` |
| `VSDC_MODE` | `mock`, `test` or `production` | `test` for certification |
| `VSDC_BASE_URL` | Address of the VSDC | `http://vsdc-host:8080/<context>` |
| `VSDC_TIMEOUT_MS` | Wait for the VSDC | `10000` |
| `VSDC_TIN`, `VSDC_BHF_ID`, `VSDC_DEVICE_SERIAL` | The identity RRA approved | from RRA |
| `VSDC_OFFLINE_MAX_HOURS`, `OFFLINE_WARN_HOURS` | Block after 24 h, warn from 20 h without contact with RRA | `24`, `20` |
| `VSDC_OFFLINE_LIMIT_CODES` | Result codes that mean "offline limit" | `921` (to be confirmed with RRA) |
| `CIS_NAME`, `CIS_VERSION` | Printed on every receipt and shown in About. Keep the version equal to the release | `ERP-CMSR`, `1.0.0` |
| `BUILD_HASH`, `SUPPORT_CONTACT` | Shown in Help > About | git commit, phone and email |
| `BACKUP_DIR`, `BACKUP_OFFSITE_DIR`, `BACKUP_RETENTION_DAYS`, `BACKUP_HOUR` | Where, how long and when backups are written | `/var/backups/cmsr`, `30`, `2` |
| `SMTP_*` | Email for password codes and proformas | |
| `REQUIRE_OPEN_SHIFT` | Cashiers must open a shift | `true` |

Changing from the simulator to the RRA test VSDC and then to production is **only an environment change**.

## 5. Installing the RRA VSDC on Tomcat 9

The WAR file and the approved credentials come from RRA after the application is accepted; they are not part of this repository.

1. Install Java 11 and Apache Tomcat 9 on the VSDC computer (a small server or the shop PC that stays on).
2. Copy the RRA `.war` file into Tomcat's `webapps/` folder. Tomcat unpacks it and the **context path is the file name** without `.war` (for example `vsdc`).
3. In `conf/server.xml` set the HTTP connector port (default 8080). If the API runs on the same machine, use a different port from the back office.
4. Start Tomcat (`bin/startup.sh`) and watch `logs/catalina.out` until the application reports it has started.
5. The VSDC address is then `http://<vsdc-host>:<port>/<context>`; put it in `VSDC_BASE_URL`.
6. The VSDC computer needs a **permanent internet connection** to RRA. After 24 hours without contact it stops issuing receipt numbers.
7. Keep Tomcat as a service (systemd) so it starts after a power cut, and keep its `logs/` folder: RRA may ask for it.


**Before going live:** put the official RRA logo in `api/assets/invoice/rra-ebm-logo.png` (8-bit PNG, not interlaced). The file shipped with the source is a placeholder stamp.

## 6. Initialise the device

1. Sign in as the administrator and open **Settings > Devices**.
2. Check that TIN, branch id and serial match what RRA approved, then press **Initialize**. The VSDC answers with the SDC id and MRC number.
3. Press **Sync codes** and **Sync item classes**.
4. Make one test sale and check that the receipt shows the SDC information and a QR code.

## 7. Backups and restore

- Encrypted PostgreSQL backups run every night at `BACKUP_HOUR` into `BACKUP_DIR`, are copied to `BACKUP_OFFSITE_DIR` and kept for `BACKUP_RETENTION_DAYS` days. Settings > Backups shows them and a weekly restore test.
- Take a backup before every upgrade (Settings > Backups > Back up now).
- To restore on a new server: install as in section 3, put the **same `APP_ENCRYPTION_KEY`** in `.env`, stop the API and worker, and restore the dump with `pg_restore` into an empty database, then start them again.

## 8. Upgrading

```bash
git pull
docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.production up -d --build
```

The database migrations run on start. Check Help > About for the new version and build, and keep `CIS_VERSION` equal to the release. Roll back by restoring the backup you took before the upgrade.

## 9. Troubleshooting

| Problem | Check |
|---|---|
| "VSDC blocked" | `docker compose -f infra/docker-compose.prod.yml logs api worker`, the VSDC computer, `VSDC_BASE_URL`, firewall |
| Initialization answers 901 | TIN, branch id and serial are not the approved ones |
| Items stay "Pending" | The worker container is not running (`docker compose ps`) |
| Cannot sign in after restore | `JWT_*` and `APP_ENCRYPTION_KEY` differ from the old server |
