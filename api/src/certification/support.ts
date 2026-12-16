/**
 * Certification run support (CMSR-83): a real API + outbox + database against the stateful VSDC simulator over HTTP, and an
 * evidence recorder. One `cert()` per test T01–T28; each one writes evidence/<runDate>/T##/{result.json, notes.md, request.json,
 * response.json, receipt.txt, ...}. Every file says which environment it ran on: MOCK runs are NOT valid for RRA
 * (CERT_ENV=OFFICIAL is only for a run against the RRA Test VSDC with approved credentials).
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { createPrismaOutboxDeps, devicesWithDueRows, processDeviceOutbox } from '../lib/outbox/outbox.processor.js';
import {
  CUSTOMER_SOURCE_TYPE, IMPORT_SOURCE_TYPE, ITEM_SOURCE_TYPE, PURCHASE_SOURCE_TYPE, STOCK_MOVEMENT_SOURCE_TYPE, USER_SOURCE_TYPE,
  markCustomerFailed, markCustomerSent, markImportFailed, markImportSent, markItemFailed, markItemSent, markPurchaseFailed, markPurchaseSent,
  markStockMovementFailed, markStockMovementSent, markUserSyncedToRra, registerOnDead, registerOnSent,
} from '../jobs.js';
import { createVsdcMockApp } from '../vsdc-mock/app.js';
import { createTestCompany } from '../test/helpers.js';
import { createSaleItem, stockIn } from '../test/salesFixtures.js';

export const CERT_ENV = process.env.CERT_ENV === 'OFFICIAL' ? 'OFFICIAL' : 'MOCK';
export const ENV_BANNER = CERT_ENV === 'MOCK' ? 'MOCK: not valid for RRA (run against the stateful VSDC simulator, synthetic data)' : 'OFFICIAL Test VSDC';
export const runDate = (): string => process.env.CERT_RUN_DATE ?? toKigaliIsoDate();
/** <repo>/evidence/<runDate>; the process runs in api/, so the repository root is one level up. */
export const evidenceRoot = (): string => path.resolve(process.cwd(), '..', 'evidence', runDate());

const app = createApp();

/** The same "delivered / dead" handlers the worker registers, so synced rows turn SENT in a run. */
let handlersRegistered = false;
function registerWorkerHandlers(): void {
  if (handlersRegistered) return;
  handlersRegistered = true;
  registerOnSent(USER_SOURCE_TYPE, markUserSyncedToRra);
  registerOnSent(ITEM_SOURCE_TYPE, markItemSent);
  registerOnDead(ITEM_SOURCE_TYPE, markItemFailed);
  registerOnSent(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementSent);
  registerOnDead(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementFailed);
  registerOnSent(CUSTOMER_SOURCE_TYPE, markCustomerSent);
  registerOnDead(CUSTOMER_SOURCE_TYPE, markCustomerFailed);
  registerOnSent(PURCHASE_SOURCE_TYPE, markPurchaseSent);
  registerOnDead(PURCHASE_SOURCE_TYPE, markPurchaseFailed);
  registerOnSent(IMPORT_SOURCE_TYPE, markImportSent);
  registerOnDead(IMPORT_SOURCE_TYPE, markImportFailed);
}
export type Stack = Awaited<ReturnType<typeof startStack>>;

/** A company with an initialized device on its own simulator, codes and item classes synced, health OK. */
export async function startStack(name: string) {
  registerWorkerHandlers();
  const server: Server = createVsdcMockApp().listen(0);
  const simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const setup = await createTestCompany(name);
  // The certification run uses the shipped default: every sale needs the buyer's mobile (RRA #35).
  await prisma.appSetting.deleteMany({ where: { companyId: setup.company.id, key: 'requireClientMobile' } });
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `cert-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  const deviceId = device.id;
  const sim = () => request(simUrl);
  const simState = async () => (await sim().get('/__sim/state')).body.find((row: { tin: string }) => row.tin === setup.company.tin);
  const simRequests = async (p?: string): Promise<{ at: string; path: string; body: Record<string, unknown>; resultCd: string | null }[]> =>
    (await sim().get('/__sim/requests').query(p ? { path: p } : {})).body.filter((row: { body: { tin?: string } }) => row.body.tin === setup.company.tin);
  const call = (method: 'get' | 'post' | 'put' | 'patch', url: string, auth = setup.admin.auth) => {
    const r = request(app)[method](url).set(auth);
    return method === 'post' ? r.set('Idempotency-Key', randomUUID()) : r;
  };
  // Every new sale document names a buyer mobile, as a cashier would; a test that needs another passes its own.
  const newSale = ['/api/v1/sales/invoices', '/api/v1/training/sales/invoices', '/api/v1/proformas'];
  const send = (url: string, body: Record<string, unknown> = {}, auth = setup.admin.auth) =>
    call('post', url, auth).send(newSale.includes(url) ? { custMobile: '0788000000', ...body } : body);
  const runOutbox = async () => {
    const deps = createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined });
    for (const id of await devicesWithDueRows(prisma)) if (id === deviceId) await processDeviceOutbox(id, deps);
  };
  const initialize = async () => {
    await request(app).post(`/api/v1/devices/${deviceId}/initialize`).set(setup.admin.auth).send({}).expect(200);
    await request(app).post('/api/v1/rra/sync/codes').set(setup.admin.auth).send({}).expect(200);
    await request(app).post('/api/v1/rra/sync/item-classes').set(setup.admin.auth).send({}).expect(200);
    await prisma.device.update({ where: { id: deviceId }, data: { lastHealthOkAt: new Date() } });
  };
  const item = (nameOfItem: string, price = '1180', tax = 'B') => createSaleItem(setup.company.id, { name: nameOfItem, defaultPrice: price, taxTyCd: tax });
  const stock = (itemId: string, qty: number) => stockIn({ ...setup, device: { id: deviceId } }, [{ itemId, qty }]);
  const sale = (itemId: string, qty: number, amount: number, extra: Record<string, unknown> = {}) =>
    send('/api/v1/sales/invoices', { lines: [{ itemId, qty: String(qty) }], payments: [{ methodCd: '01', amount: String(amount) }], ...extra });
  const journal = async (invoiceId: string) => (await prisma.electronicJournal.findFirst({ where: { invoiceId }, orderBy: { id: 'desc' } }))?.text ?? null;
  return {
    app, simUrl, setup, deviceId, sim, simState, simRequests, call, send, runOutbox, initialize, item, stock, sale, journal,
    stop: async () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type CertContext = {
  stack: Stack;
  /** Saves evidence/<runDate>/T##/<name> (JSON for objects, text for strings). */
  attach: (name: string, data: unknown) => void;
  note: (text: string) => void;
};

/**
 * Registers one certification test. `body` arranges data through the API, runs the scenario and asserts; whatever it attaches is
 * saved as evidence, and result.json says PASS or FAIL with the environment. The stack is shared by the file (beforeAll).
 */
export function cert(id: string, title: string, rraRows: string, body: (t: CertContext) => Promise<void>, options: { initialize?: boolean } = {}): void {
  let stack: Stack;
  describe(`${id} ${title}`, () => {
    beforeAll(async () => {
      stack = await startStack(`CERT ${id}`);
      if (options.initialize !== false) await stack.initialize();
    }, 60_000);
    afterAll(async () => {
      await stack.stop();
      await prisma.$disconnect();
    });
    it(`${id}: ${title} (RRA ${rraRows})`, async () => {
      const dir = path.join(evidenceRoot(), id);
      mkdirSync(dir, { recursive: true });
      const notes: string[] = [];
      const started = Date.now();
      const write = (name: string, data: unknown) => writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
      let status: 'PASS' | 'FAIL' = 'PASS';
      let error: string | undefined;
      try {
        await body({ stack, attach: write, note: (text) => notes.push(text) });
      } catch (caught) {
        status = 'FAIL';
        error = caught instanceof Error ? caught.message.slice(0, 600) : String(caught);
        throw caught;
      } finally {
        write('result.json', { id, title, rraRows, status, error, environment: CERT_ENV, banner: ENV_BANNER, vsdcUrl: stack.simUrl, durationMs: Date.now() - started, finishedAt: new Date().toISOString() });
        write('notes.md', `# ${id} ${title}\n\nRRA compliance rows: ${rraRows}\n\nEnvironment: ${ENV_BANNER}\n\nResult: ${status}${error ? `\n\n${error}` : ''}\n\n${notes.map((line) => `- ${line}`).join('\n')}\n`);
      }
    }, 120_000);
  });
}
