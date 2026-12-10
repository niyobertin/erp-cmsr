/**
 * End-to-end harness: the real API, outbox processor and reconcile step against the stateful VSDC
 * simulator over HTTP (no fakes in between). Every fiscal value here is SYNTHETIC.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, devicesWithDueRows, processDeviceOutbox } from '../../lib/outbox/outbox.processor.js';
import { reconcileUnansweredReceipts } from '../../modules/sales/sales.service.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany } from '../helpers.js';
import { createSaleItem, stockIn } from '../salesFixtures.js';

const app = createApp();
let server: Server;
let simUrl: string;
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let deviceId: string;

const sim = () => request(simUrl);
const simState = async () => (await sim().get('/__sim/state')).body.find((row: { tin: string }) => row.tin === setup.company.tin);

async function runOutbox() {
  const deps = createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined });
  for (const id of await devicesWithDueRows(prisma)) if (id === deviceId) await processDeviceOutbox(id, deps);
}

const send = (path: string, body: Record<string, unknown>) =>
  request(app).post(path).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send(body);

beforeAll(async () => {
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setup = await createTestCompany('HARNESS LTD');
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `sim-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  deviceId = device.id;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('harness: CIS against the VSDC simulator', () => {
  it('initializes the device and syncs codes and item classes through the normal entry points', async () => {
    const init = await request(app).post(`/api/v1/devices/${deviceId}/initialize`).set(setup.admin.auth).send({}).expect(200);
    expect(init.body).toMatchObject({ initialized: true });
    const device = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    expect(device.sdcId).toMatch(/^SDC\d{9}$/);
    expect(device.mrcNo).toMatch(/^WIS\d{8}$/);

    await request(app).post('/api/v1/rra/sync/codes').set(setup.admin.auth).send({}).expect(200);
    await request(app).post('/api/v1/rra/sync/item-classes').set(setup.admin.auth).send({}).expect(200);
    expect(await prisma.code.findUnique({ where: { cls_cd: { cls: '12', cd: '11' } } })).toMatchObject({ active: true });
    expect(await prisma.itemClass.findUnique({ where: { code: '5059690800' } })).not.toBeNull();
    await prisma.device.update({ where: { id: deviceId }, data: { lastHealthOkAt: new Date() } });
  });

  it('signs NS, NR, CS, TS and PS with their own counters and a shared total, as the VSDC records them', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Harness juice', defaultPrice: '1180' });
    await stockIn({ ...setup, device: { id: deviceId } }, [{ itemId: item.id, qty: 10 }]);

    const ns = await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '2' }], payments: [{ methodCd: '01', amount: '2360' }] });
    expect(ns.status, JSON.stringify(ns.body)).toBe(201);
    const nr = await send(`/api/v1/sales/invoices/${ns.body.invoice.id}/refund`, {
      lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Damaged', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }],
    }).expect(201);
    const cs = await send(`/api/v1/sales/invoices/${ns.body.invoice.id}/copy`, {}).expect(201);
    const ts = await send('/api/v1/training/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] }).expect(201);
    const ps = await send('/api/v1/proformas', { lines: [{ itemId: item.id, qty: '3' }], validUntil: addDaysIso(toKigaliIsoDate(), 7) }).expect(201);

    const labels = [ns, nr, cs, ts, ps].map((r) => r.body.invoice.label);
    expect(labels).toEqual(['NS', 'NR', 'CS', 'TS', 'PS']);
    const state = await simState();
    expect(state.counters).toEqual({ NS: 1, NR: 1, CS: 1, TS: 1, PS: 1 });
    expect(state.totalReceipts).toBe(5);

    // The CIS stored exactly what the simulator signed.
    const signatures = await prisma.invoiceSignature.findMany({ where: { invoiceId: { in: [ns, nr, cs, ts, ps].map((r) => r.body.invoice.id) } }, orderBy: { totRcptNo: 'asc' } });
    expect(signatures.map((sig) => `${sig.rcptNo}/${sig.totRcptNo} ${sig.label}`)).toEqual(['1/1 NS', '1/2 NR', '1/3 CS', '1/4 TS', '1/5 PS']);
    expect(ts.body.receiptText).toContain('TRAINING MODE');
    expect(ps.body.receiptText).toContain('PROFORMA');
    expect(cs.body.receiptText).toContain('COPY');
  });

  it('reports stock in order: saveStockItems before saveStockMaster, with the remaining quantity', async () => {
    await sim().delete('/__sim/requests');
    await runOutbox();
    const log: { path: string; resultCd: string }[] = (await sim().get('/__sim/requests')).body;
    const paths = log.map((row) => row.path);
    expect(paths.filter((path) => path === '/stock/saveStockItems').length).toBeGreaterThan(0);
    expect(paths.indexOf('/stock/saveStockItems')).toBeLessThan(paths.indexOf('/stockMaster/saveStockMaster'));
    expect(log.every((row) => row.resultCd === '000')).toBe(true);
    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { warehouse: { branchId: setup.hq.id }, item: { name: 'Harness juice' } } });
    const item = await prisma.item.findFirstOrThrow({ where: { companyId: setup.company.id, name: 'Harness juice' } });
    expect((await simState()).stockMaster[item.itemCd]).toBe(Number(balance.qty));
  });

  it('recovers a sale the VSDC signed but whose answer was lost: same number, same signature, counted once', async () => {
    const item = await prisma.item.findFirstOrThrow({ where: { companyId: setup.company.id, name: 'Harness juice' } });
    await sim().post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'lose-response' }).expect(201);
    const lost = await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] }).expect(503);
    expect(lost.body.error.code).toBe('VSDC_NO_ANSWER');
    expect((await simState()).totalReceipts).toBe(6); // the VSDC did sign it

    await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] }).expect(409);

    expect(await reconcileUnansweredReceipts()).toMatchObject({ finished: 1, failed: 0 });
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: lost.body.error.details.invoiceId }, include: { signature: true } });
    expect(invoice.status).toBe('APPROVED');
    expect(invoice.signature).toMatchObject({ rcptNo: 2, totRcptNo: 6, label: 'NS' });
    expect((await simState()).totalReceipts).toBe(6);
    expect((await simState()).counters.NS).toBe(2);

    await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] }).expect(201);
  });

  it('a VSDC refusal fails the receipt without signing; an outage blocks receipts once the health check sees it', async () => {
    const item = await prisma.item.findFirstOrThrow({ where: { companyId: setup.company.id, name: 'Harness juice' } });
    await sim().post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'result', resultCd: '921' }).expect(201);
    const refused = await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    const failed = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: refused.body.error.details.invoiceId } });
    expect(failed).toMatchObject({ status: 'FAILED', rraResultCd: '921' });
    expect(await prisma.electronicJournal.count({ where: { invoiceId: failed.id } })).toBe(0);

    await prisma.device.update({ where: { id: deviceId }, data: { lastHealthOkAt: new Date(Date.now() - 10 * 60_000) } });
    const blocked = await send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] }).expect(423);
    expect(blocked.body.error.code).toBe('VSDC_BLOCKED');
  });
});
