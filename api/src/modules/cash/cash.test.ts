import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: { id: string; itemCd: string };
let shiftId: string;
let saleId: string;
let receiptNo = 0;

const auth = () => setup.admin.auth;
const post = (path: string, body: unknown, key = randomUUID()) =>
  request(app).post(`/api/v1${path}`).set(auth()).set('Idempotency-Key', key).send(body as object);

const sale = (payments: { methodCd: string; amount: string }[], key = randomUUID()) =>
  post('/sales/invoices', { lines: [{ itemId: item.id, qty: 2 }], payments }, key);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'CASH SHIFT LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
  vsdc.reply('/trnsSales/saveSales', () => {
    receiptNo += 1;
    return vsdcOk({
      rcptNo: receiptNo,
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: receiptNo,
      vsdcRcptPbctDate: '20260709120305',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  });
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
  item = await createSaleItem(setup.company.id, { name: 'Rice 1kg', taxTyCd: 'A', defaultPrice: '1000' });
  await stockIn(setup, [{ itemId: item.id, qty: 20 }]);
});

afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('cash shifts (CMSR-68) and movements (CMSR-69)', () => {
  it('opens one shift per device with the opening float; a second open is refused', async () => {
    const opened = await post('/cash/shifts', { openingFloat: 5000 }).expect(201);
    shiftId = opened.body.id;
    expect(opened.body).toMatchObject({
      status: 'OPEN',
      branchId: setup.hq.id,
      deviceId: setup.device.id,
      openedById: setup.admin.user.id,
      totals: { openingFloat: '5000.00', expectedCash: '5000.00', countedCash: null, variance: null },
    });
    const again = await post('/cash/shifts', { openingFloat: 0 }).expect(409);
    expect(again.body.error.code).toBe('SHIFT_ALREADY_OPEN');

    const current = await request(app).get('/api/v1/cash/shifts/current').set(auth()).expect(200);
    expect(current.body.id).toBe(shiftId);
  });

  it('links the sale to the shift and counts only the cash tender', async () => {
    const created = await sale([
      { methodCd: '01', amount: '1500' },
      { methodCd: '06', amount: '500' },
    ]).expect(201);
    saleId = created.body.invoice.id;
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: saleId } })).shiftId).toBe(shiftId);

    const shift = await request(app).get(`/api/v1/cash/shifts/${shiftId}`).set(auth()).expect(200);
    expect(shift.body.totals).toMatchObject({
      cashSales: '1500.00',
      saleTotal: '2000.00',
      saleCount: 1,
      expectedCash: '6500.00',
    });
    expect(shift.body.totals.payments).toEqual([
      { methodCd: '01', methodName: 'CASH', sales: '1500.00', refunds: '0.00', net: '1500.00' },
      { methodCd: '06', methodName: 'MOBILE MONEY', sales: '500.00', refunds: '0.00', net: '500.00' },
    ]);
  });

  it('pays a cash refund out of the drawer', async () => {
    const refund = await post(`/sales/invoices/${saleId}/refund`, {
      lines: [{ lineId: item.id, qty: 1 }],
      refundReasonCd: '01',
      justification: 'Customer changed their mind',
      recipientName: 'Alice',
      payments: [{ methodCd: '01', amount: 1000 }],
    }).expect(201);
    expect(refund.body.invoice.receiptType).toBe('REFUND');
    const shift = await request(app).get(`/api/v1/cash/shifts/${shiftId}`).set(auth()).expect(200);
    expect(shift.body.totals).toMatchObject({ cashRefunds: '1000.00', expectedCash: '5500.00', refundCount: 1 });
  });

  it('records deposits and withdrawals, and never withdraws more cash than the drawer holds', async () => {
    const cashIn = await post('/cash/movements', { type: 'IN', amount: 2000, reason: 'Float top-up' }).expect(201);
    expect(cashIn.body).toMatchObject({ shiftId, type: 'IN', amount: '2000.00', reason: 'Float top-up' });
    await post('/cash/movements', { type: 'OUT', amount: 500, reason: 'Taxi for delivery' }).expect(201);
    const tooMuch = await post('/cash/movements', { type: 'OUT', amount: 10_000, reason: 'Too much' }).expect(422);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_CASH');

    const shift = await request(app).get(`/api/v1/cash/shifts/${shiftId}`).set(auth()).expect(200);
    expect(shift.body.totals).toMatchObject({ cashIn: '2000.00', cashOut: '500.00', expectedCash: '7000.00' });
    const movements = await request(app).get(`/api/v1/cash/movements?shiftId=${shiftId}`).set(auth()).expect(200);
    expect(movements.body.data.map((row: { type: string }) => row.type)).toEqual(['OUT', 'IN']);
  });

  it('refuses to close while a receipt waits for the VSDC, then closes with a server-side variance', async () => {
    vsdc.down('/trnsSales/saveSales');
    const pending = await sale([{ methodCd: '01', amount: '2000' }]).expect(503);
    expect(pending.body.error.code).toBe('VSDC_NO_ANSWER');
    const pendingId = pending.body.error.details.invoiceId as string;
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: pendingId } })).status).toBe('PENDING_SIGNATURE');
    const blocked = await post(`/cash/shifts/${shiftId}/close`, { countedCash: 7000 }).expect(409);
    expect(blocked.body.error.code).toBe('SHIFT_HAS_PENDING_RECEIPTS');

    await prisma.salesInvoice.update({ where: { id: pendingId }, data: { status: 'FAILED' } });
    vsdc.reply('/trnsSales/saveSales', () => {
      receiptNo += 1;
      return vsdcOk({
        rcptNo: receiptNo,
        intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
        rcptSign: 'TQZMKL57AGBMSTPO',
        totRcptNo: receiptNo,
        vsdcRcptPbctDate: '20260709120305',
        sdcId: 'SDC010000005',
        mrcNo: 'WIS01006230',
      });
    });

    const closed = await post(`/cash/shifts/${shiftId}/close`, { countedCash: 6900, note: 'Short by 100' }).expect(200);
    expect(closed.body).toMatchObject({
      status: 'CLOSED',
      closedById: setup.admin.user.id,
      totals: { expectedCash: '7000.00', countedCash: '6900.00', variance: '-100.00' },
    });
    const again = await post(`/cash/shifts/${shiftId}/close`, { countedCash: 6900 }).expect(409);
    expect(again.body.error.code).toBe('SHIFT_ALREADY_CLOSED');
  });

  it('blocks sales without an open shift when REQUIRE_OPEN_SHIFT is on, and allows them after opening', async () => {
    const previous = config.REQUIRE_OPEN_SHIFT;
    config.REQUIRE_OPEN_SHIFT = true;
    try {
      const blocked = await sale([{ methodCd: '01', amount: '2000' }]).expect(423);
      expect(blocked.body.error.code).toBe('SHIFT_REQUIRED');
      await post('/cash/shifts', { openingFloat: 0 }).expect(201);
      await sale([{ methodCd: '01', amount: '2000' }]).expect(201);
    } finally {
      config.REQUIRE_OPEN_SHIFT = previous;
    }
  });

  it('enforces permissions and branch/company isolation', async () => {
    const cashier = await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] });
    const stockKeeper = await createTestUser({ role: 'StockKeeper', companyId: setup.company.id, branchIds: [setup.hq.id] });
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });

    await request(app).get('/api/v1/cash/shifts/current').set(cashier.auth).expect(200);
    await post('/cash/movements', { type: 'IN', amount: 100, reason: 'Test' }).expect(201);
    const forbidden = await request(app).post('/api/v1/cash/movements').set(stockKeeper.auth).send({ type: 'IN', amount: 100, reason: 'Test' });
    expect(forbidden.status).toBe(403);
    await request(app).get('/api/v1/cash/shifts').set(auditor.auth).expect(200);
    const auditorWrite = await request(app).post('/api/v1/cash/movements').set(auditor.auth).send({ type: 'IN', amount: 100, reason: 'Test' });
    expect(auditorWrite.status).toBe(403);

    const other = await createCompanyWithDevice(vsdc.url, 'OTHER CASH LTD');
    const notMine = await request(app).get(`/api/v1/cash/shifts/${shiftId}`).set(other.admin.auth).expect(404);
    expect(notMine.body.error.code).toBe('SHIFT_NOT_FOUND');
  });
});
