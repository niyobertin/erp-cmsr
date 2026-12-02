import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeShortages, stockShortages } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { createTestUser } from '../../test/helpers.js';
import * as ledger from '../stock/stockLedger.service.js';
import { assertSellable } from './stockCheck.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let warehouseId: string;

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
  setup = await createCompanyWithDevice(vsdc.url, 'STOCK CHECK LTD');
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

const sellable = (lines: { itemId: string; qty: string }[]) =>
  prisma.$transaction((tx) => assertSellable(tx, { companyId: setup.company.id, warehouseId, lines }));

describe('assertSellable (CMSR-45, T10)', () => {
  it('blocks a good above stock with item, requested and available in the details', async () => {
    const soda = await createSaleItem(setup.company.id, { name: 'Soda 33cl' });
    warehouseId = await stockIn(setup, [{ itemId: soda.id, qty: 3 }]);
    await expect(sellable([{ itemId: soda.id, qty: '3' }])).resolves.toBeUndefined();
    try {
      await sellable([{ itemId: soda.id, qty: '3.5' }]);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ status: 422, code: 'INSUFFICIENT_STOCK' });
      const details = (error as { details: unknown }).details;
      expect(stockShortages(details)).toEqual([{ itemId: soda.id, itemCd: soda.itemCd, name: 'Soda 33cl', requested: '3.500', available: '3.000' }]);
      expect(describeShortages(details)).toEqual(['Soda 33cl: 3 in stock, 3.5 asked']);
    }
  });

  it('lets a service with zero stock through', async () => {
    const delivery = await createSaleItem(setup.company.id, { name: 'Delivery', itemTyCd: 'SERVICE' });
    await expect(sellable([{ itemId: delivery.id, qty: '10' }])).resolves.toBeUndefined();
  });

  it('adds up the same item on several lines', async () => {
    const juice = await createSaleItem(setup.company.id, { name: 'Juice' });
    await stockIn(setup, [{ itemId: juice.id, qty: 4 }]);
    await expect(sellable([{ itemId: juice.id, qty: '2' }, { itemId: juice.id, qty: '2' }])).resolves.toBeUndefined();
    await expect(sellable([{ itemId: juice.id, qty: '2' }, { itemId: juice.id, qty: '2.001' }])).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: { lines: [expect.objectContaining({ requested: '4.001', available: '4.000' })] },
    });
  });

  it('lets exactly one of two parallel tills sell the last unit', async () => {
    const last = await createSaleItem(setup.company.id, { name: 'Last unit' });
    await stockIn(setup, [{ itemId: last.id, qty: 1 }]);
    // Each "till" checks and then takes the stock in one transaction, as the sale flow does.
    const till = () =>
      prisma.$transaction(async (tx) => {
        await assertSellable(tx, { companyId: setup.company.id, warehouseId, lines: [{ itemId: last.id, qty: '1' }] });
        // allowNegative: only assertSellable may stop the second till here, not the ledger's own check.
        await ledger.post(tx, {
          branchId: setup.hq.id,
          deviceId: setup.device.id,
          warehouseId,
          sarTyCd: '11',
          registrationType: 'A',
          occurredAt: new Date(),
          sourceType: 'SALE',
          userId: setup.admin.user.id,
          allowNegative: true,
          lines: [{ itemId: last.id, qty: '1', unitPrice: '1000' }],
        });
      });
    const results = await Promise.allSettled([till(), till()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  });

  it('refuses an item of another company', async () => {
    const other = await createCompanyWithDevice(vsdc.url, 'OTHER STOCK LTD');
    const foreign = await createSaleItem(other.company.id);
    await expect(sellable([{ itemId: foreign.id, qty: '1' }])).rejects.toMatchObject({ code: 'ITEM_NOT_FOUND' });
  });
});

describe('GET /sales/stock-check', () => {
  it('answers per item without locking, services always sufficient', async () => {
    const cashier = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.Cashier, branchIds: [setup.hq.id] });
    const water = await createSaleItem(setup.company.id, { name: 'Water' });
    const fee = await createSaleItem(setup.company.id, { name: 'Fee', itemTyCd: 'SERVICE' });
    await stockIn(setup, [{ itemId: water.id, qty: 2 }]);
    const ok = await request(app).get(`/api/v1/sales/stock-check?lines=${water.id}:2,${fee.id}:5`).set(cashier.auth).expect(200);
    expect(ok.body).toMatchObject({ ok: true, warehouseId });
    const short = await request(app).get(`/api/v1/sales/stock-check?lines=${water.id}:1.5,${water.id}:1`).set(cashier.auth).expect(200);
    expect(short.body.ok).toBe(false);
    expect(short.body.lines).toEqual([expect.objectContaining({ itemId: water.id, requested: '2.500', available: '2.000', sufficient: false, service: false })]);
    await request(app).get('/api/v1/sales/stock-check?lines=nonsense').set(cashier.auth).expect(400);
    await request(app).get(`/api/v1/sales/stock-check?lines=${water.id}:0`).set(cashier.auth).expect(400);
    const stockKeeper = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.StockKeeper, branchIds: [setup.hq.id] });
    await request(app).get(`/api/v1/sales/stock-check?lines=${water.id}:1`).set(stockKeeper.auth).expect(403);
  });
});
