#!/usr/bin/env node
/**
 * pnpm docs:screenshots (CMSR-84): regenerates docs/user-manual/screenshots/*.png from a RUNNING back office, so the manual
 * always shows the current screens. Development use only: it signs in with the seeded DEMO administrator
 * (docs/dev/seed-credentials.md) on a local demo database. Never point it at production.
 *
 *   DOCS_BRANCH (default Headquarter)  DOCS_BASE_URL (default http://localhost:5173)  DOCS_USER / DOCS_PASSWORD (demo login)  CHROME_PATH (system Chrome)
 */
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'backoffice/package.json'))('@playwright/test');
const base = process.env.DOCS_BASE_URL ?? 'http://localhost:5173';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)) {
  console.error('Refusing to run: DOCS_BASE_URL must be a local development server.');
  process.exit(1);
}
const executablePath = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((candidate) => candidate && existsSync(candidate));
const out = path.join(root, 'docs/user-manual/screenshots');
mkdirSync(out, { recursive: true });

const pages = {
  dashboard: 'dashboard', cash: 'sales/cash', pos: 'sales/pos', invoices: 'sales/invoices', proformas: 'sales/proformas',
  daily: 'reports/daily', plu: 'reports/plu', detailed: 'reports/detailed', journal: 'reports/journal', items: 'catalogue/items',
};
const browser = await chromium.launch({ executablePath });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
await page.goto(`${base}/login`);
await page.screenshot({ path: path.join(out, 'login.png') });
await page.getByLabel('Username').fill(process.env.DOCS_USER ?? 'admin');
await page.getByLabel('Password', { exact: true }).fill(process.env.DOCS_PASSWORD ?? 'Demo@2026');
await page.getByRole('button', { name: 'Sign in', exact: true }).click();
await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15000 });
// Work in the branch that has the demo data (text of the branch in the switcher; DOCS_BRANCH overrides).
const wanted = process.env.DOCS_BRANCH ?? 'Headquarter';
if (!(await page.getByRole('button', { name: 'Switch branch' }).innerText()).includes(wanted)) {
  await page.getByRole('button', { name: 'Switch branch' }).click();
  await page.getByText(wanted, { exact: false }).first().click();
  await page.waitForTimeout(800);
}
for (const [name, route] of Object.entries(pages)) {
  // In-app navigation keeps the in-memory access token.
  await page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, `/${route}`);
  await page.waitForTimeout(2200);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log(`✓ ${name}.png`);
}
await browser.close();
