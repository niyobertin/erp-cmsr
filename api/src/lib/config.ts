import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

// Load apps/api/.env if present. The repository-root .env is no longer auto-loaded;
// put all backend vars in apps/api/.env (the app reads it from its own directory).
loadEnv();

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_TZ: z.string().default('Africa/Kigali'),
  // Reverse proxies in front of the API: with them, the caller's address (audit log, rate limits) is read from X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  APP_ENCRYPTION_KEY: z.string().min(1),
  // Sign-in cookie SameSite. 'strict' when the front end and API share a site; 'none' (needs HTTPS) when the front end is on another site, e.g. Vercel + Render.
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  CORS_ORIGINS: z.string().min(1).transform((value) => value.split(',').map((origin) => origin.trim())),
  VSDC_MODE: z.enum(['mock', 'test', 'production']),
  VSDC_BASE_URL: z.string().url(),
  VSDC_TIMEOUT_MS: z.coerce.number().int().positive(),
  VSDC_TIN: z.string().min(1),
  VSDC_BHF_ID: z.string().min(1),
  VSDC_DEVICE_SERIAL: z.string().min(1),
  VSDC_OFFLINE_MAX_HOURS: z.coerce.number().positive(),
  // CMSR-33: warn admins after this many hours without RRA contact (the block comes at VSDC_OFFLINE_MAX_HOURS).
  OFFLINE_WARN_HOURS: z.coerce.number().positive().default(20),
  // Result codes that mean "the VSDC refuses to issue numbers because of the offline limit" (comma separated).
  // TODO(RRA): confirm the exact code on the Test VSDC; 921 (sales data cannot be received) is the closest in spec v1.0.5.
  VSDC_OFFLINE_LIMIT_CODES: z.string().default('921').transform((value) => value.split(',').map((code) => code.trim()).filter(Boolean)),
  VSDC_STOCK_IO_PATH: z.string().startsWith('/'),
  // Worker (CMSR-30 / CMSR-31): VSDC health checks and outbox polling. 45 s keeps a stopped VSDC within
  // the 60 s "blocked" target even when the first failed check waits for its timeout.
  VSDC_HEALTH_INTERVAL_MS: z.coerce.number().int().positive().default(45_000),
  VSDC_HEALTH_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  VSDC_HEALTH_RETRY_MS: z.coerce.number().int().positive().default(5_000),
  OUTBOX_POLL_MS: z.coerce.number().int().positive().default(5_000),
  // Receipt printing (CMSR-61): time to connect and flush a network print job.
  PRINT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  // Service mode (CMSR-21): the TIN-change reset is only available when this is true. Off by default.
  // CMSR-72: where expense receipt scans are kept (a local volume; mount it and back it up with the database).
  EXPENSE_FILES_DIR: z.string().default('./data/expense-files'),
  SERVICE_MODE_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  // Where encrypted database backups are written (TIN reset now, nightly backups in CMSR-82).
  BACKUP_DIR: z.string().min(1).default('./backups'),
  // Nightly backups (CMSR-82): a second copy goes here (a mounted off-site or network folder); empty = not configured.
  BACKUP_OFFSITE_DIR: z.string().optional().transform((value) => (value && value.trim() !== '' ? value : undefined)),
  // Backups older than this are removed (both folders); the newest one is always kept.
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  // Kigali hour (0-23) after which the nightly backup may run, and the days between restore tests.
  BACKUP_HOUR: z.coerce.number().int().min(0).max(23).default(2),
  RESTORE_TEST_INTERVAL_DAYS: z.coerce.number().int().min(1).default(7),
  CIS_NAME: z.string().min(1),
  CIS_VERSION: z.string().min(1),
  /** Shown in Help > About (CMSR-84): the git commit of the build, set by the release script. */
  BUILD_HASH: z.string().default('dev'),
  /** Shown in Help > About: who to call for support. */
  SUPPORT_CONTACT: z.string().default(''),
  REQUIRE_OPEN_SHIFT: z.enum(['true', 'false']).transform((value) => value === 'true'),
  FEATURE_SEND_ITEM_COMPOSITION: z.enum(['true', 'false']).transform((value) => value === 'true'),
  // Swagger UI at /api/docs. Defaults to on outside production.
  API_DOCS_ENABLED: z.enum(['true', 'false']).optional().transform((value) => (value === undefined ? undefined : value === 'true')),
  // Outgoing email (nodemailer). Without SMTP_HOST, development writes emails to MAIL_DEV_DIR and
  // tests keep them in memory; production refuses to start.
  SMTP_HOST: z.string().optional().transform((value) => value || undefined),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  SMTP_USER: z.string().optional().transform((value) => value || undefined),
  SMTP_PASS: z.string().optional().transform((value) => value || undefined),
  // Brevo HTTPS API key (xkeysib-...). Takes the place of SMTP where outbound SMTP is blocked (Render free plan).
  BREVO_API_KEY: z.string().optional().transform((value) => value || undefined),
  MAIL_FROM: z.string().min(1).default('ERP-CMSR <no-reply@localhost>'),
  MAIL_DEV_DIR: z.string().default('.dev-mail'),
}).refine((env) => env.NODE_ENV !== 'production' || Boolean(env.SMTP_HOST || env.BREVO_API_KEY), {
  message: 'SMTP_HOST or BREVO_API_KEY is required in production',
  path: ['SMTP_HOST'],
});

export const config = environmentSchema.parse(process.env);