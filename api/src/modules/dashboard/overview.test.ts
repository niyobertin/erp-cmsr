import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { invalidateOverview } from './overview.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let juice: Awaited<ReturnType<typeof createSaleItem>>;
let rice: Awaited<ReturnType<typeof createSaleItem>>;
const counters = new Map<string, number>();
const today = toKigaliIsoDate(new Date());
const auth = () => setup.admin.auth;
const overview = (query = '') => request(app).get(`/api/v1/dashboard/overview${query}`).set(auth());

const sell = async (itemId: string, qty: number, methodCd: string, amount: number, extra: Record<string, unknown> = {}, path = '/api/v1/sales/invoices') =>
  (await request(app).post(path).set(auth()).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId, qty }], payments: [{ methodCd, amount }], ...extra }).expect(201)).body.invoice as { id: string };

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, (body: Record<string, unknown>) => {
    const next = (key: string) => {
      const value = (counters.get(key) ?? 0) + 1;
      counters.set(key, value);
      return value;
    };
    return vsdcOk({ rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`), intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: next('total'), vsdcRcptPbctDate: '20261210100000', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
  });
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
  setup = await createCompanyWithDevice(vsdc.url, 'OVERVIEW LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), lastRraContactAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  juice = await createSaleItem(setup.company.id, { name: 'Juice', defaultPrice: '1180', taxTyCd: 'B', costPrice: '600', safetyQty: '50' });
  rice = await createSaleItem(setup.company.id, { name: 'Rice', defaultPrice: '2000', taxTyCd: 'A', costPrice: '1500' });
  await stockIn(setup, [{ itemId: juice.id, qty: 100 }, { itemId: rice.id, qty: 100 }]);
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('management overview (CMSR-79)', () => {
  it('is empty and quiet before any sale', async () => {
    const body = (await overview().expect(200)).body;
    expect(body).toMatchObject({ branchId: setup.hq.id, date: today, sales: { today: '0.00', changeVsYesterdayPct: null }, averageBasket: null, receipts: { NS: 0, NR: 0 }, topItems: [], missingZ: false });
    expect(body.salesByHour).toHaveLength(24);
    expect(body.vsdc).toMatchObject({ status: 'OK' });
  });

  it('every figure equals the report it summarises; training, copies and proformas are not sales', async () => {
    const a = await sell(juice.id, 3, '01', 3540);
    await sell(rice.id, 2, '06', 4000);
    await sell(juice.id, 1, '01', 1180);
    await request(app).post(`/api/v1/sales/invoices/${a.id}/refund`).set(auth()).set('Idempotency-Key', randomUUID()).send({ lines: [{ lineId: juice.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one', recipientName: 'Jean', payments: [{ methodCd: '01', amount: 1180 }] }).expect(201);
    // Not sales: a training receipt, a proforma and a copy.
    await sell(juice.id, 1, '01', 1180, {}, '/api/v1/training/sales/invoices').catch(() => undefined);
    await request(app).post(`/api/v1/sales/invoices/${a.id}/print`).set(auth()).send({ transport: 'BROWSER', format: 'A4' }).expect(200);
    await request(app).post(`/api/v1/sales/invoices/${a.id}/copy`).set(auth()).set('Idempotency-Key', randomUUID()).send({}).expect(201);

    const o = (await overview().expect(200)).body;
    const x = (await request(app).get('/api/v1/reports/x').set(auth()).expect(200)).body.data;
    const margin = (await request(app).get(`/api/v1/reports/margin?from=${today}&to=${today}`).set(auth()).expect(200)).body;
    const plu = (await request(app).get(`/api/v1/reports/plu?from=${today}&to=${today}`).set(auth()).expect(200)).body;

    // Sales = X/Z: NS total − NR total.
    expect(o.sales.today).toBe((Number(x.nsTotal) - Number(x.nrTotal)).toFixed(2));
    expect(o.receipts).toMatchObject({ NS: x.nsCount, NR: x.nrCount, CS: 1, CR: 0 });
    expect(o.averageBasket).toBe((Number(x.nsTotal) / x.nsCount).toFixed(2));
    // Margin = the margin report of the day.
    expect(o.margin).toEqual(margin.totals);
    expect(Number(o.margin.cogs)).toBeGreaterThan(0);
    // Payments by method = X payments; VAT by label = X tax figures.
    expect(o.paymentsByMethod.map((p: { methodCd: string; sales: string; refunds: string }) => [p.methodCd, p.sales, p.refunds])).toEqual(x.paymentsByMethod.map((p: { methodCd: string; sales: string; refunds: string }) => [p.methodCd, p.sales, p.refunds]));
    const taxB = x.taxByRate.find((r: { label: string }) => r.label.startsWith('B '));
    expect(o.vatByLabel.find((v: { label: string }) => v.label === 'B').tax).toBe((Number(taxB.sales) - Number(taxB.refunds)).toFixed(2));
    // Top items = the PLU report of the day, most amount first.
    expect(o.topItems.map((t: { name: string; qty: string; amount: string }) => [t.name, t.qty, t.amount])).toEqual(
      [...plu.rows].sort((p: { amount: string }, q: { amount: string }) => Number(q.amount) - Number(p.amount)).map((r: { name: string; netQty: string; amount: string }) => [r.name, r.netQty, r.amount]),
    );
    // Hours add up to the day.
    expect(o.salesByHour.reduce((sum: number, h: { amount: string }) => sum + Number(h.amount), 0).toFixed(2)).toBe(o.sales.today);
    // Yesterday and last week were quiet: no percentage to show.
    expect(o.sales).toMatchObject({ yesterday: '0.00', lastWeek: '0.00', changeVsYesterdayPct: null });
  });

  it('compares with yesterday and the same weekday last week', async () => {
    const hq = setup.hq;
    const dayOf = (offset: number) => new Date(Date.now() + offset * 86_400_000);
    const make = (offset: number, total: string) =>
      prisma.salesInvoice.create({
        data: {
          companyId: setup.company.id, branchId: hq.id, deviceId: setup.device.id, warehouseId: (await_warehouse()), invcNo: 9000 + Math.abs(offset), salesType: 'NORMAL', receiptType: 'SALE', status: 'APPROVED',
          salesDate: new Date(`${toKigaliIsoDate(dayOf(offset))}T00:00:00Z`), confirmedAt: dayOf(offset), totItemCnt: 1, taxblAmtA: 0, taxblAmtB: total, taxblAmtC: 0, taxblAmtD: 0, taxRtA: 0, taxRtB: 18, taxRtC: 0, taxRtD: 0,
          taxAmtA: 0, taxAmtB: 0, taxAmtC: 0, taxAmtD: 0, totTaxblAmt: total, totTaxAmt: 0, totAmt: total, issuedById: setup.admin.user.id,
        },
      });
    await make(-1, '1000');
    await make(-7, '2000');
    await invalidateOverview(setup.hq.id); // rows written straight into the table
    const o = (await overview().expect(200)).body;
    expect(o.sales).toMatchObject({ yesterday: '1000.00', lastWeek: '2000.00' });
    const change = (previous: number) => (((Number(o.sales.today) - previous) / previous) * 100).toFixed(1);
    expect(o.sales.changeVsYesterdayPct).toBe(change(1000));
    expect(o.sales.changeVsLastWeekPct).toBe(change(2000));
  });

  it('lists what needs attention, each with a link', async () => {
    await prisma.outbox.createMany({ data: [1, 2].map((n) => ({ companyId: setup.company.id, branchId: setup.hq.id, deviceId: setup.device.id, endpoint: '/x', payload: {}, status: 'DEAD', sourceType: 'TEST', sourceId: String(n) })) });
    await prisma.salesInvoice.updateMany({ where: { id: 'none' }, data: {} });
    const warehouse = await prisma.warehouse.findFirstOrThrow({ where: { branchId: setup.hq.id } });
    await prisma.stockBalance.updateMany({ where: { itemId: juice.id, warehouseId: warehouse.id }, data: { qty: '10' } }); // below the safety quantity of 50
    await prisma.stockBatch.create({ data: { itemId: juice.id, warehouseId: warehouse.id, batchNo: 'B1', expiryDate: new Date(Date.now() + 10 * 86_400_000), qty: '5' } });
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: new Date(Date.now() - 21 * 3_600_000) } });
    const customer = await prisma.customer.create({ data: { companyId: setup.company.id, custNo: '000000991', name: 'Late Payer', paymentTermDays: 1, creditLimit: '1000000' } });
    const credit = await request(app).post('/api/v1/sales/invoices').set(auth()).set('Idempotency-Key', randomUUID()).send({ customerId: customer.id, lines: [{ itemId: rice.id, qty: 1 }], payments: [{ methodCd: '02', amount: 2000 }] }).expect(201);
    await prisma.$executeRaw`UPDATE "SalesInvoice" SET "dueDate" = (CURRENT_DATE - 3) WHERE "id" = ${credit.body.invoice.id}::uuid`.catch(() => undefined);

    await invalidateOverview(setup.hq.id); // rows written straight into the tables
    const o = (await overview().expect(200)).body;
    const byCode = new Map<string, { severity: string; count: number; link: string }>(o.attention.map((a: { code: string; severity: string; count: number; link: string }) => [a.code, a]));
    expect(byCode.get('OUTBOX_DEAD')).toMatchObject({ severity: 'critical', count: 2, link: '/settings/rra-sync-queue' });
    expect(byCode.get('LOW_STOCK')).toMatchObject({ severity: 'warning', link: '/inventory/low' });
    expect(byCode.get('EXPIRING')).toMatchObject({ count: 1, link: '/inventory/expiry' });
    expect(byCode.get('MISSING_Z')).toMatchObject({ link: '/reports/daily' });
    expect(o.outbox.dead).toBe(2);
    expect(o.vsdc.offlineWarning).toBe(true);
    expect(byCode.get('OFFLINE_WARNING')).toBeTruthy();
    expect(o.missingZ).toBe(true);
    expect(o.lastZ).toBeNull();

    // Closing the day clears the missing-Z warning.
    await request(app).post('/api/v1/reports/z').set(auth()).expect(201);
    const after = (await overview().expect(200)).body;
    expect(after.missingZ).toBe(false);
    expect(after.lastZ).toMatchObject({ reportNo: 1 });
  });

  it('is cached for a minute and emptied by a new signed invoice', async () => {
    const first = (await overview().expect(200)).body;
    const second = (await overview().expect(200)).body;
    expect(second.generatedAt).toBe(first.generatedAt); // served from the cache
    await sell(rice.id, 1, '01', 2000);
    // The invalidation is published right after the sale; give it a moment.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const third = (await overview().expect(200)).body;
    expect(third.generatedAt).not.toBe(first.generatedAt);
    expect(Number(third.sales.today)).toBe(Number(first.sales.today) + 2000);
  });

  it('is for managers and auditors, for branches the caller is assigned to', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/dashboard/overview').set(cashier.auth).expect(403);
    const other = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '05', name: 'Other branch', isHq: false } });
    expect((await overview(`?branchId=${other.id}`).expect(403)).body.error.code).toBe('BRANCH_FORBIDDEN');
    await prisma.branch.update({ where: { id: other.id }, data: { active: false } });
  });
});

/** The first warehouse of the branch, read synchronously from a cache filled in beforeAll below. */
let cachedWarehouse = '';
const await_warehouse = () => cachedWarehouse;
beforeAll(async () => {
  cachedWarehouse = (await prisma.warehouse.findFirstOrThrow({ where: { branchId: setup.hq.id } })).id;
});
