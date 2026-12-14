import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { addDaysIso, toKigaliIsoDate, stockDirection } from '@cmsr/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import * as ledger from './stockLedger.service.js';
import { resolveWarehouse } from './warehouses.service.js';
import { prisma } from '../../lib/prisma.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';

const app = createApp();
let server: Server;
let simUrl: string;
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let keeper: Awaited<ReturnType<typeof createTestUser>>;
let cashier: Awaited<ReturnType<typeof createTestUser>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let milk: Awaited<ReturnType<typeof createSaleItem>>; // expiry-tracked

const as = (user = keeper) => ({ ...user.auth, 'x-branch-id': setup.hq.id });
const post = (path: string, body: Record<string, unknown> = {}, user = keeper) => request(app).post(`/api/v1/stock${path}`).set(as(user)).send(body);
const get = (path: string, user = keeper) => request(app).get(`/api/v1/stock${path}`).set(as(user));
const balance = async (itemId: string) => Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId, warehouse: { branchId: setup.hq.id } } })).qty);
const adjust = (sarTyCd: '06' | '16', lines: Record<string, unknown>[]) => post('/adjustments', { sarTyCd, reason: 'Test movement', lines }).expect(201);
const day = (offset: number) => addDaysIso(toKigaliIsoDate(), offset);
const batches = async (itemId: string) =>
  (await prisma.stockBatch.findMany({ where: { itemId }, orderBy: { expiryDate: 'asc' } })).map((b) => ({ batchNo: b.batchNo, qty: Number(b.qty) }));

beforeAll(async () => {
  await seedSaleCodeLists();
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  setup = await createTestCompany('COUNTS LTD');
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `cnt-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(setup.admin.auth).send({}).expect(200);
  keeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
  cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
  item = await createSaleItem(setup.company.id, { name: 'Rice 25kg', taxTyCd: 'A' });
  milk = await createSaleItem(setup.company.id, { name: 'Milk 1L', taxTyCd: 'A' });
  await prisma.item.update({ where: { id: milk.id }, data: { trackExpiry: true, safetyQty: '20' } });
  await prisma.item.update({ where: { id: item.id }, data: { costPrice: '500', safetyQty: '10' } });
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('stock counts (CMSR-47)', () => {
  it('posting books the difference against the live balance: 06 for more, 16 for less, reported to RRA', async () => {
    const other = await createSaleItem(setup.company.id, { name: 'Beans 10kg', taxTyCd: 'A' });
    await adjust('06', [{ itemId: item.id, qty: 50 }, { itemId: other.id, qty: 30 }]);
    const count = (await post('/counts', { note: 'Year end' }).expect(201)).body;
    expect(count).toMatchObject({ status: 'OPEN', countNo: 1, lineCount: 2, countedCount: 0 });
    // A sale-like movement after the snapshot: the count compares with what the ledger holds NOW.
    await adjust('16', [{ itemId: item.id, qty: 5 }]);
    const saved = (await request(app).put(`/api/v1/stock/counts/${count.id}/lines`).set(as()).send({ lines: [{ itemId: item.id, countedQty: 42 }, { itemId: other.id, countedQty: 33 }] }).expect(200)).body;
    const line = saved.lines.find((l: { itemId: string }) => l.itemId === item.id);
    expect(line).toMatchObject({ systemQty: '50.000', expectedQty: '45.000', countedQty: '42.000', difference: '-3.000' });
    expect(saved.countedCount).toBe(2);

    const posted = (await post(`/counts/${count.id}/post`).expect(200)).body;
    expect(posted.status).toBe('POSTED');
    expect(posted.sarNos).toHaveLength(2);
    expect(await balance(item.id)).toBe(42);
    expect(await balance(other.id)).toBe(33);
    const movements = await prisma.stockMovement.findMany({ where: { sourceType: 'COUNT', sourceId: count.id }, orderBy: { sarNo: 'asc' } });
    expect(movements.map((m) => m.sarTyCd).sort()).toEqual(['06', '16']);
    expect(movements.every((m) => m.remark === 'Stock count 1')).toBe(true);
    const outbox = await prisma.outbox.findMany({ where: { sourceId: { in: movements.map((m) => m.id) } } });
    expect(outbox.filter((row) => row.endpoint === '/stock/saveStockItems')).toHaveLength(2);
    expect(outbox.filter((row) => row.endpoint === '/stockMaster/saveStockMaster')).toHaveLength(2);
    // Variance value is kept at posting: -3 × cost 500.
    const detail = (await get(`/counts/${count.id}`).expect(200)).body;
    expect(detail.lines.find((l: { itemId: string }) => l.itemId === item.id)).toMatchObject({ expectedQty: '45.000', difference: '-3.000', unitCost: '500.00', varianceValue: '-1500.00' });
    const sum = detail.lines.reduce((total: number, l: { varianceValue: string }) => total + Number(l.varianceValue), 0);
    expect(Number(detail.varianceValue)).toBeCloseTo(sum, 2);
  });

  it('leaves uncounted items alone and guards the flow: one open count, no empty post, no edits after posting, stock.adjust only', async () => {
    await adjust('06', [{ itemId: item.id, qty: 10 }]);
    const count = (await post('/counts').expect(201)).body;
    expect((await post('/counts').expect(409)).body.error.code).toBe('COUNT_ALREADY_OPEN');
    expect((await post(`/counts/${count.id}/post`).expect(422)).body.error.code).toBe('COUNT_EMPTY');
    await post('/counts', {}, cashier).expect(403);
    await request(app).put(`/api/v1/stock/counts/${count.id}/lines`).set(as()).send({ lines: [{ itemId: item.id, countedQty: 10 }] }).expect(200);
    const posted = (await post(`/counts/${count.id}/post`).expect(200)).body;
    expect(posted.sarNos).toEqual([]); // nothing differed: nothing to adjust
    expect(await prisma.stockMovement.count({ where: { sourceType: 'COUNT', sourceId: count.id } })).toBe(0);
    expect((await post(`/counts/${count.id}/post`).expect(409)).body.error.code).toBe('COUNT_POSTED');
    await request(app).put(`/api/v1/stock/counts/${count.id}/lines`).set(as()).send({ lines: [{ itemId: item.id, countedQty: 9 }] }).expect(409);
    // A new count can be opened now, and an item found that the system did not hold is added with 0 on the system.
    const next = (await post('/counts').expect(201)).body;
    expect(next.countNo).toBe(2);
    const found = (await request(app).put(`/api/v1/stock/counts/${next.id}/lines`).set(as()).send({ lines: [{ itemId: milk.id, countedQty: 0 }, { itemId: item.id, countedQty: 12 }] }).expect(200)).body;
    expect(found.lines.find((l: { itemId: string }) => l.itemId === milk.id)).toMatchObject({ systemQty: '0.000', countedQty: '0.000', difference: '0.000' });
    expect((await get('/counts?status=OPEN').expect(200)).body.total).toBe(1);
  });
});

describe('batches, expiry and FEFO (CMSR-47)', () => {
  const run = async (sarTyCd: string, qty: number, allowNegative = false) => {
    const device = await prisma.device.findFirstOrThrow({ where: { branchId: setup.hq.id } });
    const warehouse = await prisma.warehouse.findFirstOrThrow({ where: { branchId: setup.hq.id } });
    return prisma.$transaction((tx) =>
      ledger.post(tx, {
        branchId: setup.hq.id,
        deviceId: device.id,
        warehouseId: warehouse.id,
        sarTyCd,
        registrationType: 'M',
        occurredAt: new Date(),
        sourceType: 'SALE',
        userId: keeper.user.id,
        allowNegative,
        lines: [{ itemId: milk.id, qty, unitPrice: '600' }],
      }),
    );
  };
  const stockIn = (expiry: string | null, qty: number, batchNo?: string) =>
    adjust('06', [{ itemId: milk.id, qty, ...(expiry ? { expiryDate: expiry } : {}), ...(batchNo ? { batchNo } : {}) }]);

  it('requires an expiry date on stock-in of an expiry-tracked item', async () => {
    const res = await post('/adjustments', { sarTyCd: '06', reason: 'Opening stock', lines: [{ itemId: milk.id, qty: 5 }] }).expect(422);
    expect(res.body.error.code).toBe('EXPIRY_REQUIRED');
  });

  it('takes sales first-expiry-first-out over three batches, skips expired stock, and writes the batch on the RRA line', async () => {
    await stockIn(day(-2), 5, 'OLD'); // already expired
    await stockIn(day(30), 10, 'LATE');
    await stockIn(day(10), 10); // auto batch number
    await stockIn(day(5), 10, 'SOON');
    expect(await batches(milk.id)).toEqual([
      { batchNo: 'OLD', qty: 5 },
      { batchNo: 'SOON', qty: 10 },
      { batchNo: expect.stringMatching(/^AUTO-\d{8}$/), qty: 10 },
      { batchNo: 'LATE', qty: 10 },
    ]);

    const sold = await run('11', 13);
    expect(sold!.movement.lines.map((l) => [l.batchId, Number(l.qty)])).toEqual([['SOON', 10], [expect.stringMatching(/^AUTO-/), 3]]);
    expect(sold!.movement.lines.every((l) => l.expiryDate !== null)).toBe(true);
    expect(sold!.movement.lines[1]!.balanceAfter.toString()).toBe('22');
    const payload = (await prisma.outbox.findFirstOrThrow({ where: { sourceId: sold!.movement.id, endpoint: '/stock/saveStockItems' } })).payload as { itemList: { itemExprDt?: string | null; qty: number }[]; totItemCnt: number };
    expect(payload.totItemCnt).toBe(2);
    expect(payload.itemList.map((l) => l.itemExprDt)).toEqual([day(5).replace(/-/g, ''), day(10).replace(/-/g, '')]);

    // 7 AUTO + 10 LATE sellable (17 of the 22); the 5 expired units cannot be sold.
    expect(await balance(milk.id)).toBe(22);
    const refused = await run('11', 20).catch((error) => error);
    expect(refused.code).toBe('STOCK_EXPIRED');
    expect(await balance(milk.id)).toBe(22);
    await run('11', 12);
    expect((await batches(milk.id)).filter((b) => b.qty > 0)).toEqual([{ batchNo: 'OLD', qty: 5 }, { batchNo: 'LATE', qty: 5 }]);
    // Writing expired stock off (adjustment 16) is allowed and takes the expired batch first.
    await adjust('16', [{ itemId: milk.id, qty: 6 }]);
    expect((await batches(milk.id)).filter((b) => b.qty > 0)).toEqual([{ batchNo: 'LATE', qty: 4 }]);
    expect(await balance(milk.id)).toBe(4);
    expect(stockDirection('11')).toBe('OUT');
  });

  it('lists batches with days left, filters by expiring soon, and suggests FEFO to the till', async () => {
    await stockIn(day(-1), 2, 'GONE');
    await stockIn(day(3), 4, 'NEAR');
    await stockIn(day(90), 6, 'FAR');
    const all = (await get('/batches').expect(200)).body.data;
    expect(all.map((b: { batchNo: string; daysLeft: number }) => [b.batchNo, b.daysLeft])).toEqual([['GONE', -1], ['NEAR', 3], ['FAR', 90]]);
    const soon = (await get('/batches?expiringWithinDays=7').expect(200)).body.data;
    expect(soon.map((b: { batchNo: string }) => b.batchNo)).toEqual(['GONE', 'NEAR']);

    const fefo = (await request(app).get('/api/v1/pos/fefo-suggestion').query({ itemId: milk.id }).set(as(cashier)).expect(200)).body;
    expect(fefo).toMatchObject({ itemId: milk.id, trackExpiry: true });
    expect(fefo.batches.map((b: { batchNo: string }) => b.batchNo)).toEqual(['NEAR', 'FAR']);
    const plain = (await request(app).get('/api/v1/pos/fefo-suggestion').query({ itemId: item.id }).set(as(cashier)).expect(200)).body;
    expect(plain).toMatchObject({ trackExpiry: false, batches: [] });
  });
});

describe('closing stock by date and low stock (CMSR-47)', () => {
  const postAt = async (sarTyCd: string, qty: number, occurredAt: Date) => {
    const device = await prisma.device.findFirstOrThrow({ where: { branchId: setup.hq.id } });
    await prisma.$transaction(async (tx) => {
      const warehouse = await resolveWarehouse(tx, setup.hq.id);
      return ledger.post(tx, {
        branchId: setup.hq.id,
        deviceId: device.id,
        warehouseId: warehouse.id,
        sarTyCd,
        registrationType: 'M',
        occurredAt,
        sourceType: 'ADJUSTMENT',
        userId: keeper.user.id,
        lines: [{ itemId: item.id, qty, unitPrice: '500' }],
      });
    });
  };

  it('closing stock for a past date equals the replay of the ledger lines up to the end of that Kigali day', async () => {
    await postAt('06', 100, new Date(`${day(-10)}T09:00:00Z`));
    await postAt('16', 30, new Date(`${day(-5)}T23:30:00Z`)); // 01:30 the next Kigali day
    await postAt('06', 7, new Date(`${day(-2)}T08:00:00Z`));
    // Independent replay: the signed sum of the lines of movements before the end of the day.
    const replay = async (date: string) => {
      const end = new Date(`${addDaysIso(date, 1)}T00:00:00+02:00`);
      const lines = await prisma.stockMovementLine.findMany({ where: { itemId: item.id, movement: { occurredAt: { lt: end } } }, include: { movement: { select: { sarTyCd: true } } } });
      return lines.reduce((sum, l) => sum + (stockDirection(l.movement.sarTyCd) === 'IN' ? Number(l.qty) : -Number(l.qty)), 0);
    };
    for (const [offset, expected] of [[-11, 0], [-10, 100], [-6, 100], [-5, 100], [-4, 70], [-2, 77], [0, 77]] as const) {
      const res = (await get(`/closing?date=${day(offset)}`).expect(200)).body;
      const row = res.rows.find((r: { itemId: string }) => r.itemId === item.id);
      expect(Number(row?.qty ?? 0), `closing ${day(offset)}`).toBe(expected);
      expect(expected).toBe(await replay(day(offset)));
    }
    const res = (await get(`/closing?date=${day(-2)}`).expect(200)).body;
    expect(res.rows[0]).toMatchObject({ qty: '77.000', avgCost: '500.00', value: '38500.00' });
    expect(res.totalValue).toBe('38500.00');
    await get('/closing?date=yesterday').expect(400);
  });

  it('lists items below their safety quantity', async () => {
    await adjust('06', [{ itemId: item.id, qty: 4 }]); // safetyQty 10
    await stockInMilk();
    const low = (await get('/low').expect(200)).body.data;
    expect(low).toEqual([expect.objectContaining({ itemId: item.id, qty: '4.000', safetyQty: '10.000', shortBy: '6.000' })]);
    await adjust('06', [{ itemId: item.id, qty: 6 }]); // now exactly at the safety quantity: not below
    expect((await get('/low').expect(200)).body.data).toEqual([]);
  });
});

async function stockInMilk() {
  await post('/adjustments', { sarTyCd: '06', reason: 'Milk delivery', lines: [{ itemId: milk.id, qty: 25, expiryDate: day(20) }] }).expect(201);
}
