import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Decimal, addDaysIso, kigaliDayStart, toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import * as ledger from '../stock/stockLedger.service.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.default.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let receipt = 0;

function signing() {
  return () => {
    receipt += 1;
    return vsdcOk({
      rcptNo: receipt,
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: receipt,
      vsdcRcptPbctDate: '20261210093000',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

/** Stock in through the ledger, as purchases (02) will once CMSR-62/63 exist. */
async function receive(itemId: string, qty: string, unitCost: string, occurredAt = new Date(), sarTyCd = '02') {
  return prisma.$transaction(async (tx) => {
    const warehouse = await ensureDefaultWarehouse(tx, setup.hq);
    return ledger.post(tx, {
      branchId: setup.hq.id,
      deviceId: setup.device.id,
      warehouseId: warehouse.id,
      sarTyCd,
      registrationType: 'M',
      occurredAt,
      sourceType: 'ADJUSTMENT',
      userId: setup.admin.user.id,
      lines: [{ itemId, qty, unitPrice: unitCost, unitCost }],
    });
  });
}

async function balance(itemId: string) {
  return prisma.stockBalance.findFirstOrThrow({ where: { itemId, warehouse: { branchId: setup.hq.id } } });
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, signing());
  setup = await createCompanyWithDevice(vsdc.url, 'COSTING TEST LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
});

afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('weighted-average cost (CMSR-48)', () => {
  it('computes the average, starting again from the incoming cost when there was no stock', () => {
    expect(ledger.nextAverageCost('10', '100', '10', '130').toFixed(2)).toBe('115.00');
    expect(ledger.nextAverageCost('3', '10', '1', '11').toFixed(2)).toBe('10.25');
    expect(ledger.nextAverageCost('0', '999', '5', '40').toFixed(2)).toBe('40.00');
    expect(ledger.nextAverageCost('-2', '50', '5', '40').toFixed(2)).toBe('40.00');
    // Rounded half-up to 2 decimals: (1 × 0.01 + 2 × 0.02) / 3 = 0.01666…
    expect(ledger.nextAverageCost('1', '0.01', '2', '0.02').toFixed(2)).toBe('0.02');
  });

  it('moves the average on mixed purchases, costs sales and returns, and values stock at Σ qty × avgCost', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Costed item', defaultPrice: '236' });
    const lastWeek = kigaliDayStart(addDaysIso(toKigaliIsoDate(), -7));
    await receive(item.id, '10', '100', lastWeek);
    await receive(item.id, '10', '130');
    expect((await balance(item.id)).avgCost.toFixed(2)).toBe('115.00');

    // Sale of 4: each line records qty × average at signing, and the stock-out line leaves at the average.
    const sale = await request(app)
      .post('/api/v1/sales/invoices')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ itemId: item.id, qty: '4' }], payments: [{ methodCd: '01', amount: '944' }] })
      .expect(201);
    const saleLine = await prisma.salesInvoiceLine.findFirstOrThrow({ where: { invoiceId: sale.body.invoice.id } });
    expect(saleLine.costAmt.toFixed(2)).toBe('460.00');
    const outLine = await prisma.stockMovementLine.findFirstOrThrow({
      where: { movement: { sourceType: 'SALE', sourceId: sale.body.invoice.id } },
    });
    expect(outLine.unitCost.toFixed(2)).toBe('115.00');
    expect(outLine.avgCostAfter.toFixed(2)).toBe('115.00');

    // A later purchase at a different cost moves the average again.
    await receive(item.id, '4', '160');
    expect((await balance(item.id)).avgCost.toFixed(2)).toBe('124.00'); // (16 × 115 + 4 × 160) / 20

    // Return of 1: comes back at what it cost when sold (115), not at the current average or the price.
    await request(app)
      .post(`/api/v1/sales/invoices/${sale.body.invoice.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ lineId: item.id, qty: 1 }],
        refundReasonCd: '01',
        justification: 'Damaged',
        recipientName: 'Customer',
        payments: [{ methodCd: '01', amount: 236 }],
      })
      .expect(201);
    const returnLine = await prisma.stockMovementLine.findFirstOrThrow({
      where: { movement: { sourceType: 'REFUND' }, itemId: item.id },
    });
    expect(returnLine.unitCost.toFixed(2)).toBe('115.00');
    const afterReturn = await balance(item.id);
    expect(afterReturn.qty.toFixed(3)).toBe('21.000');
    expect(afterReturn.avgCost.toFixed(2)).toBe('123.57'); // (20 × 124 + 1 × 115) / 21

    // Incoming adjustment (06) enters at the current average: the average does not move.
    await request(app)
      .post('/api/v1/stock/adjustments')
      .set(setup.admin.auth)
      .send({ sarTyCd: '06', reason: 'Found in the back store', lines: [{ itemId: item.id, qty: 2 }] })
      .expect(201);
    const afterAdjustment = await balance(item.id);
    expect(afterAdjustment.qty.toFixed(3)).toBe('23.000');
    expect(afterAdjustment.avgCost.toFixed(2)).toBe('123.57');

    // Valuation equals Σ qty × avgCost over the live balances.
    const valuation = await request(app).get('/api/v1/reports/stock-valuation').set(setup.admin.auth).expect(200);
    const row = valuation.body.rows.find((r: { itemId: string }) => r.itemId === item.id);
    expect(row).toMatchObject({ qty: '23.000', avgCost: '123.57', value: '2842.11' });
    const balances = await prisma.stockBalance.findMany({ where: { warehouse: { branchId: setup.hq.id }, qty: { not: 0 } } });
    const expected = balances.reduce((sum, b) => sum.plus(new Decimal(b.qty.toString()).times(b.avgCost.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)), new Decimal(0));
    expect(valuation.body.totalValue).toBe(expected.toFixed(2));

    // As of last week, only the first purchase existed: replayed from the ledger.
    const past = await request(app)
      .get(`/api/v1/reports/stock-valuation?asOf=${toKigaliIsoDate(lastWeek)}`)
      .set(setup.admin.auth)
      .expect(200);
    expect(past.body.asOf).toBe(toKigaliIsoDate(lastWeek));
    expect(past.body.rows.find((r: { itemId: string }) => r.itemId === item.id)).toMatchObject({ qty: '10.000', avgCost: '100.00', value: '1000.00' });

    // Margin: 4 sold − 1 refunded; net sales exclude VAT; COGS 460 − 115.
    const today = toKigaliIsoDate();
    const margin = await request(app)
      .get(`/api/v1/reports/margin?from=${today}&to=${today}&groupBy=item`)
      .set(setup.admin.auth)
      .expect(200);
    expect(margin.body.rows.find((r: { key: string }) => r.key === item.id)).toMatchObject({
      qty: '3.000',
      netSales: '600.00',
      cogs: '345.00',
      margin: '255.00',
      marginPct: '42.50',
    });
  });

  it('excludes training and proforma documents from the margin and leaves their stock alone', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Practice item', defaultPrice: '118' });
    await receive(item.id, '5', '50');
    await request(app)
      .post('/api/v1/training/sales/invoices')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '118' }] })
      .expect(201);
    await request(app)
      .post('/api/v1/proformas')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ itemId: item.id, qty: '2' }], validUntil: addDaysIso(toKigaliIsoDate(), 5) })
      .expect(201);
    const today = toKigaliIsoDate();
    const margin = await request(app).get(`/api/v1/reports/margin?from=${today}&to=${today}`).set(setup.admin.auth).expect(200);
    expect(margin.body.rows.find((r: { key: string }) => r.key === item.id)).toBeUndefined();
    expect((await balance(item.id)).qty.toFixed(3)).toBe('5.000');
  });

  it('values processed goods at what their components cost from stock', async () => {
    const flour = await createSaleItem(setup.company.id, { name: 'Flour', itemTyCd: 'RAW_MATERIAL', costPrice: '1' });
    const bread = await createSaleItem(setup.company.id, { name: 'Bread' });
    await receive(flour.id, '10', '30');
    await prisma.itemComponent.create({ data: { parentItemId: bread.id, componentItemId: flour.id, qty: '2' } });
    await request(app)
      .post('/api/v1/stock/processing')
      .set(setup.admin.auth)
      .send({ parentItemId: bread.id, qty: 3 })
      .expect(201);
    const breadBalance = await balance(bread.id);
    expect(breadBalance.qty.toFixed(3)).toBe('3.000');
    expect(breadBalance.avgCost.toFixed(2)).toBe('60.00'); // 2 kg × 30 per loaf
  });

  it('is limited to report readers and to the caller\'s own branch data', async () => {
    const cashier = await createTestUser({ role: 'Cashier', branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/reports/stock-valuation').set(cashier.auth).expect(403);
    const other = await createCompanyWithDevice(vsdc.url, 'OTHER COSTING LTD');
    const otherValuation = await request(app).get('/api/v1/reports/stock-valuation').set(other.admin.auth).expect(200);
    expect(otherValuation.body).toMatchObject({ rows: [], totalValue: '0.00' });
    const today = toKigaliIsoDate();
    await request(app).get(`/api/v1/reports/margin?from=${today}&to=2000-01-01`).set(setup.admin.auth).expect(400);
  });
});
