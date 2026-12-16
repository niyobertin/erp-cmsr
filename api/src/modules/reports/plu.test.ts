import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import * as ledger from '../stock/stockLedger.service.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.service.js';
import { toKigaliIsoDate } from '@cmsr/shared';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
const counters = new Map<string, number>();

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
  setup = await createCompanyWithDevice(vsdc.url, 'PLU TEST LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

const sell = async (lines: { itemId: string; qty: number }[], amount: number) =>
  (await request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines, payments: [{ methodCd: '01', amount }] }).expect(201)).body.invoice as { id: string };

describe('PLU report (CMSR-77, T21)', () => {
  it('matches the invoice lines (net of refunds) and the stock balances, by item and by category', async () => {
    const drinks = await prisma.category.create({ data: { companyId: setup.company.id, name: 'Drinks' } });
    const cola = await createSaleItem(setup.company.id, { name: 'Cola', defaultPrice: '1180', taxTyCd: 'B' });
    const water = await createSaleItem(setup.company.id, { name: 'Water', defaultPrice: '500', taxTyCd: 'B' });
    const rice = await createSaleItem(setup.company.id, { name: 'Rice', defaultPrice: '2000', taxTyCd: 'B' });
    await prisma.item.updateMany({ where: { id: { in: [cola.id, water.id] } }, data: { categoryId: drinks.id } });
    await stockIn(setup, [{ itemId: cola.id, qty: 50 }, { itemId: water.id, qty: 40 }, { itemId: rice.id, qty: 10 }]);

    const first = await sell([{ itemId: cola.id, qty: 3 }, { itemId: water.id, qty: 2 }], 4540);
    await sell([{ itemId: cola.id, qty: 2 }, { itemId: rice.id, qty: 1 }], 4360);
    await request(app)
      .post(`/api/v1/sales/invoices/${first.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: cola.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one bottle', recipientName: 'Jean', payments: [{ methodCd: '01', amount: 1180 }] })
      .expect(201);

    const today = toKigaliIsoDate();
    const res = (await request(app).get(`/api/v1/reports/plu?from=${today}&to=${today}`).set(setup.admin.auth).expect(200)).body;
    const row = (name: string) => res.rows.find((r: { name: string }) => r.name === name);
    expect(row('Cola')).toMatchObject({ itemCd: cola.itemCd, unitPrice: '1180.00', taxTyCd: 'B', taxRate: '18.00', qtySold: '5.000', qtyRefunded: '1.000', netQty: '4.000', amount: '4720.00', remainingStock: '46.000', categoryName: 'Drinks' });
    expect(row('Water')).toMatchObject({ qtySold: '2.000', netQty: '2.000', amount: '1000.00', remainingStock: '38.000' });
    expect(row('Rice')).toMatchObject({ amount: '2000.00', remainingStock: '9.000', categoryName: null });
    // Independent check against the invoice lines and the balances.
    const lines = await prisma.salesInvoiceLine.findMany({ where: { itemId: cola.id, invoice: { status: { in: ['APPROVED', 'REFUNDED'] } } }, include: { invoice: { select: { receiptType: true } } } });
    const net = lines.reduce((sum, l) => sum + Number(l.totalAmt) * (l.invoice.receiptType === 'REFUND' ? -1 : 1), 0);
    expect(Number(row('Cola').amount)).toBe(net);
    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: cola.id } });
    expect(row('Cola').remainingStock).toBe(Number(balance.qty).toFixed(3));
    expect(res.totals).toEqual({ qtySold: '8.000', qtyRefunded: '1.000', netQty: '7.000', amount: '7720.00' });

    const byCategory = (await request(app).get(`/api/v1/reports/plu?from=${today}&to=${today}&groupBy=category`).set(setup.admin.auth).expect(200)).body;
    const drinksRow = byCategory.rows.find((r: { name: string }) => r.name === 'Drinks');
    expect(drinksRow).toMatchObject({ qtySold: '7.000', netQty: '6.000', amount: '5720.00', remainingStock: '84.000', unitPrice: null });
    expect(byCategory.rows.find((r: { name: string }) => r.name === 'Uncategorised')).toMatchObject({ amount: '2000.00', remainingStock: '9.000' });

    const filtered = (await request(app).get(`/api/v1/reports/plu?from=${today}&to=${today}&categoryId=${drinks.id}`).set(setup.admin.auth).expect(200)).body;
    expect(filtered.rows.map((r: { name: string }) => r.name).sort()).toEqual(['Cola', 'Water']);
    const empty = (await request(app).get('/api/v1/reports/plu?from=2020-01-01&to=2020-01-02').set(setup.admin.auth).expect(200)).body;
    expect(empty.rows).toEqual([]);
    await request(app).get(`/api/v1/reports/plu?from=${today}&to=2020-01-01`).set(setup.admin.auth).expect(400);
  });

  it('gives the price sold at, and the stock as it was at the end of the interval', async () => {
    const tea = await createSaleItem(setup.company.id, { name: 'Tea', defaultPrice: '1000', taxTyCd: 'B' });
    await stockIn(setup, [{ itemId: tea.id, qty: 10 }]);
    await sell([{ itemId: tea.id, qty: 1 }], 1000);
    await prisma.item.update({ where: { id: tea.id }, data: { defaultPrice: '2000' } });
    await sell([{ itemId: tea.id, qty: 3 }], 6000);
    await prisma.item.update({ where: { id: tea.id }, data: { defaultPrice: '9999' } }); // today's price is not reported
    // Goods received after the interval are not part of its remaining stock.
    await prisma.$transaction(async (tx) => {
      const warehouse = await ensureDefaultWarehouse(tx, setup.hq);
      await ledger.post(tx, { branchId: setup.hq.id, deviceId: setup.device.id, warehouseId: warehouse.id, sarTyCd: '06', registrationType: 'M', occurredAt: new Date(Date.now() + 3 * 86_400_000), sourceType: 'ADJUSTMENT', userId: setup.admin.user.id, lines: [{ itemId: tea.id, qty: '100', unitPrice: '0' }] });
    });

    const today = toKigaliIsoDate();
    const res = (await request(app).get(`/api/v1/reports/plu?from=${today}&to=${today}`).set(setup.admin.auth).expect(200)).body;
    expect(res.rows.find((r: { name: string }) => r.name === 'Tea')).toMatchObject({ unitPrice: '1750.00', priceVaries: true, qtySold: '4.000', amount: '7000.00', remainingStock: '6.000' });
  });
});
