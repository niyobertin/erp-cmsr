/**
 * Stock ledger (CMSR-43) and adjustments / processing (CMSR-44) — RRA #72–#74, certification test T25.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODE_CLASSES, Decimal, type CreateItemInput } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnDead, registerOnSent } from '../../lib/outbox/outbox.processor.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementFailed, markStockMovementSent } from './stock.onSent.js';
import * as ledger from './stockLedger.service.js';
import { ensureDefaultWarehouse } from './warehouses.default.js';

const app = createApp();
const CLASS = '5059690800';
type Setup = Awaited<ReturnType<typeof createCompanyWithDevice>>;
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Setup;
let warehouseId: string;

const outboxDeps = () => createPrismaOutboxDeps(prisma, { timeoutMs: 2_000, maxAttempts: 2, notifyDead: async () => {} });

async function seedRraLists() {
  for (const [cls, name] of [
    [CODE_CLASSES.TAX_TYPE, 'Tax Type'],
    [CODE_CLASSES.COUNTRY, 'Country'],
    [CODE_CLASSES.QUANTITY_UNIT, 'Quantity Unit'],
    [CODE_CLASSES.PACKAGING_UNIT, 'Packing Unit'],
    [CODE_CLASSES.STOCK_IO_TYPE, 'Stock I/O Type'],
  ] as const) {
    await prisma.codeClass.upsert({ where: { cls }, create: { cls, name }, update: {} });
  }
  const codes: [string, string][] = [
    [CODE_CLASSES.TAX_TYPE, 'A'],
    [CODE_CLASSES.TAX_TYPE, 'B'],
    [CODE_CLASSES.COUNTRY, 'RW'],
    [CODE_CLASSES.QUANTITY_UNIT, 'U'],
    [CODE_CLASSES.QUANTITY_UNIT, 'KG'],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT'],
    ...['01', '02', '03', '04', '05', '06', '11', '12', '13', '14', '15', '16'].map((cd) => [CODE_CLASSES.STOCK_IO_TYPE, cd] as [string, string]),
  ];
  for (const [cls, cd] of codes) {
    await prisma.code.upsert({ where: { cls_cd: { cls, cd } }, create: { cls, cd, name: cd, active: true }, update: { active: true } });
  }
  await prisma.itemClass.upsert({ where: { code: CLASS }, create: { code: CLASS, name: 'Class', level: 4, taxTyCd: 'B' }, update: { active: true } });
}

async function createItem(company: { admin: { auth: Record<string, string> } }, overrides: Partial<CreateItemInput> = {}) {
  const response = await request(app)
    .post('/api/v1/items')
    .set(company.admin.auth)
    .send({ itemClsCd: CLASS, itemTyCd: 'RAW_MATERIAL', name: 'Test item', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '3500', costPrice: '2000', ...overrides })
    .expect(201);
  return response.body as { id: string; itemCd: string; name: string };
}

const post = (input: Partial<ledger.StockLedgerInput> & Pick<ledger.StockLedgerInput, 'sarTyCd' | 'lines'>, company: Setup = setup, warehouse = warehouseId) =>
  prisma.$transaction((tx) =>
    ledger.post(tx, {
      branchId: company.hq.id,
      deviceId: company.device.id,
      warehouseId: warehouse,
      registrationType: 'A',
      occurredAt: new Date('2026-01-26T10:00:00Z'),
      sourceType: 'SALE',
      userId: company.admin.user.id,
      ...input,
    }),
  );

const balanceOf = async (itemId: string, warehouse = warehouseId) =>
  (await prisma.stockBalance.findUnique({ where: { itemId_warehouseId: { itemId, warehouseId: warehouse } } }))?.qty.toFixed(3) ?? '0.000';

/** Σ IN lines − Σ OUT lines of one item in one warehouse, straight from the ledger. */
async function ledgerSum(itemId: string, warehouse = warehouseId): Promise<string> {
  const rows = await prisma.$queryRaw<{ total: string }[]>`
    SELECT COALESCE(SUM(CASE WHEN m."sarTyCd" < '10' THEN l."qty" ELSE -l."qty" END), 0)::text AS "total"
    FROM "StockMovementLine" l JOIN "StockMovement" m ON m."id" = l."movementId"
    WHERE l."itemId" = ${itemId}::uuid AND m."warehouseId" = ${warehouse}::uuid`;
  return new Decimal(rows[0]!.total).toFixed(3);
}

const outboxOf = (movementId: string) =>
  prisma.outbox.findMany({ where: { sourceType: STOCK_MOVEMENT_SOURCE_TYPE, sourceId: movementId }, orderBy: { id: 'asc' } });

beforeAll(async () => {
  await seedRraLists();
  registerOnSent(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementSent);
  registerOnDead(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementFailed);
  vsdc = await startFakeVsdc();
  for (const path of ['/items/saveItems', '/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
  setup = await createCompanyWithDevice(vsdc.url, 'STOCK LEDGER LTD');
  warehouseId = (await prisma.$transaction((tx) => ensureDefaultWarehouse(tx, setup.hq))).id;
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('stock ledger (CMSR-43)', () => {
  it('maps saveStockItems exactly as the spec sample and queues saveStockMaster per item, depending on it', async () => {
    const one = await createItem(setup, { name: 'test item 1' });
    const two = await createItem(setup, { name: 'test item 2' });
    await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', registrationType: 'M', lines: [{ itemId: one.id, qty: 20, unitPrice: '2000' }, { itemId: two.id, qty: 20, unitPrice: '2000' }] });

    const posted = await post({ sarTyCd: '11', registrationType: 'M', lines: [{ itemId: one.id, qty: '10', unitPrice: '3500' }, { itemId: two.id, qty: '10', unitPrice: '3500' }] });
    expect(posted).not.toBeNull();
    const { movement, stockIoOutboxId, stockMasterOutboxIds } = posted!;
    expect(movement.orgSarNo).toBe(movement.sarNo);
    expect(movement.lines.map((line) => line.balanceAfter.toFixed(3))).toEqual(['10.000', '10.000']);

    const rows = await outboxOf(movement.id);
    expect(rows.map((row) => row.endpoint)).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster', '/stockMaster/saveStockMaster']);
    expect(rows[0]!.id).toBe(stockIoOutboxId);
    expect(rows.slice(1).map((row) => row.dependsOn)).toEqual([stockIoOutboxId, stockIoOutboxId]);
    expect(rows.slice(1).map((row) => row.id)).toEqual(stockMasterOutboxIds);
    const items = await prisma.item.findMany({ where: { id: { in: [one.id, two.id] } } });
    const code = (id: string) => items.find((item) => item.id === id)!.itemCd;
    const line = (seq: number, itemId: string, name: string) => ({
      itemSeq: seq, itemCd: code(itemId), itemClsCd: CLASS, itemNm: name, bcd: null, pkgUnitCd: 'NT', pkg: 10, qtyUnitCd: 'U', qty: 10, itemExprDt: null,
      prc: 3500, splyAmt: 35000, totDcAmt: 0, taxblAmt: 35000, taxTyCd: 'B', taxAmt: 5338.98, totAmt: 35000,
    });
    const actor = setup.admin.user.username;
    expect(rows[0]!.payload).toEqual({
      sarNo: movement.sarNo, orgSarNo: movement.sarNo, regTyCd: 'M', custTin: null, custNm: null, custBhfId: null, sarTyCd: '11', ocrnDt: '20260126',
      totItemCnt: 2, totTaxblAmt: 70000, totTaxAmt: 10677.97, totAmt: 70000, remark: null,
      regrId: actor, regrNm: actor, modrNm: actor, modrId: actor,
      itemList: [line(1, one.id, 'test item 1'), line(2, two.id, 'test item 2')],
    });
    expect(rows[1]!.payload).toEqual({ itemCd: code(one.id), rsdQty: 10, regrId: actor, regrNm: actor, modrNm: actor, modrId: actor });
  });

  it('the worker sends stock I/O first, then the remaining quantity, and the movement becomes SENT (000)', async () => {
    const item = await createItem(setup, { name: 'Worker item' });
    const posted = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: '5.5', unitPrice: '2000' }] });
    vsdc.requests.length = 0;
    await processDeviceOutbox(setup.device.id, outboxDeps());
    const stockPaths = vsdc.requests.map((sent) => sent.path).filter((path) => path.startsWith('/stock'));
    expect(stockPaths.slice(-2)).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster']);
    expect(vsdc.bodies('/stockMaster/saveStockMaster').at(-1)).toMatchObject({ tin: setup.company.tin, bhfId: '00', itemCd: item.itemCd, rsdQty: 5.5 });
    expect((await outboxOf(posted!.movement.id)).every((row) => row.status === 'SENT')).toBe(true);
    expect((await prisma.stockMovement.findUniqueOrThrow({ where: { id: posted!.movement.id } })).syncStatus).toBe('SENT');
  });

  it('a stock master message waits while its stock I/O message is failing (strict order)', async () => {
    const item = await createItem(setup, { name: 'Order item' });
    await processDeviceOutbox(setup.device.id, outboxDeps());
    vsdc.reply('/stock/saveStockItems', () => vsdcOk(null, '999'));
    const posted = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] });
    vsdc.requests.length = 0;
    await processDeviceOutbox(setup.device.id, outboxDeps());
    expect(vsdc.bodies('/stockMaster/saveStockMaster')).toHaveLength(0);
    const rows = await outboxOf(posted!.movement.id);
    expect(rows.map((row) => row.status)).toEqual(['FAILED', 'PENDING']);
    vsdc.reply('/stock/saveStockItems', () => vsdcOk(null));
    await prisma.outbox.updateMany({ where: { id: rows[0]!.id }, data: { nextTryAt: null } });
    await processDeviceOutbox(setup.device.id, outboxDeps());
    expect((await outboxOf(posted!.movement.id)).map((row) => row.status)).toEqual(['SENT', 'SENT']);
  });

  it('property: after random IN/OUT movements every balance equals the signed sum of its ledger lines', async () => {
    const items = [await createItem(setup, { name: 'Prop A' }), await createItem(setup, { name: 'Prop B' }), await createItem(setup, { name: 'Prop C' })];
    let seed = 20261201;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const expected = new Map(items.map((item) => [item.id, new Decimal(0)]));
    for (let step = 0; step < 40; step += 1) {
      const lineCount = 1 + Math.floor(random() * 3);
      const lines = Array.from({ length: lineCount }, () => ({ itemId: items[Math.floor(random() * items.length)]!.id, qty: new Decimal(Math.floor(random() * 5000) + 1).dividedBy(1000).toFixed(3), unitPrice: '100' }));
      const out = random() < 0.45;
      const sarTyCd = out ? ['11', '13', '16'][Math.floor(random() * 3)]! : ['01', '02', '06'][Math.floor(random() * 3)]!;
      const next = new Map(expected);
      for (const line of lines) next.set(line.itemId, next.get(line.itemId)!.plus(out ? new Decimal(line.qty).negated() : line.qty));
      const wouldGoNegative = [...next.values()].some((value) => value.isNegative());
      if (out && wouldGoNegative) {
        await expect(post({ sarTyCd, lines })).rejects.toMatchObject({ status: 422, code: 'INSUFFICIENT_STOCK' });
      } else {
        await post({ sarTyCd, lines });
        for (const [key, value] of next) expected.set(key, value);
      }
      for (const item of items) {
        expect(await balanceOf(item.id)).toBe(expected.get(item.id)!.toFixed(3));
        expect(await ledgerSum(item.id)).toBe(expected.get(item.id)!.toFixed(3));
      }
    }
  });

  it('blocks an OUT below zero (422 INSUFFICIENT_STOCK) without using a sarNo; allowNegative lets it through', async () => {
    const item = await createItem(setup, { name: 'Scarce' });
    const first = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: 2, unitPrice: '10' }] });
    await expect(post({ sarTyCd: '11', lines: [{ itemId: item.id, qty: 1.5, unitPrice: '10' }, { itemId: item.id, qty: 1, unitPrice: '10' }] })).rejects.toMatchObject({
      status: 422,
      code: 'INSUFFICIENT_STOCK',
      details: { lines: [expect.objectContaining({ itemCd: item.itemCd, available: '2.000', requested: '2.500' })] },
    });
    expect(await balanceOf(item.id)).toBe('2.000');
    const next = await post({ sarTyCd: '11', allowNegative: true, lines: [{ itemId: item.id, qty: 3, unitPrice: '10' }] });
    expect(next!.movement.sarNo).toBe(first!.movement.sarNo + 1);
    expect(next!.movement.lines[0]!.balanceAfter.toFixed(3)).toBe('-1.000');
    expect(await balanceOf(item.id)).toBe('-1.000');
    expect((await outboxOf(next!.movement.id))[1]!.payload).toMatchObject({ rsdQty: -1 });
  });

  it('skips services: no ledger rows and no RRA messages for them', async () => {
    const service = await createItem(setup, { name: 'Delivery fee', itemTyCd: 'SERVICE' });
    const goods = await createItem(setup, { name: 'Goods' });
    expect(await post({ sarTyCd: '11', lines: [{ itemId: service.id, qty: 1, unitPrice: '500' }] })).toBeNull();
    const mixed = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: service.id, qty: 1, unitPrice: '500' }, { itemId: goods.id, qty: 4, unitPrice: '10' }] });
    expect(mixed!.movement.lines.map((line) => line.itemId)).toEqual([goods.id]);
    expect(await outboxOf(mixed!.movement.id)).toHaveLength(2);
    expect(await prisma.stockBalance.count({ where: { itemId: service.id } })).toBe(0);
  });

  it('rejects inactive or unknown stock types and keeps sarNo gap-free per branch', async () => {
    const item = await createItem(setup, { name: 'Typed' });
    await expect(post({ sarTyCd: '09', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] })).rejects.toMatchObject({ code: 'STOCK_TYPE_INVALID' });
    await prisma.code.update({ where: { cls_cd: { cls: '12', cd: '12' } }, data: { active: false } });
    await expect(post({ sarTyCd: '12', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] })).rejects.toMatchObject({ code: 'RRA_CODE_INVALID' });
    await prisma.code.update({ where: { cls_cd: { cls: '12', cd: '12' } }, data: { active: true } });
    const numbers = (await prisma.stockMovement.findMany({ where: { branchId: setup.hq.id }, select: { sarNo: true }, orderBy: { sarNo: 'asc' } })).map((row) => row.sarNo);
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
  });

  it('keeps the ledger append-only', async () => {
    const item = await createItem(setup, { name: 'Immutable' });
    const posted = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] });
     
    await expect(prisma.$executeRaw`UPDATE "StockMovementLine" SET "qty" = 5 WHERE "movementId" = ${posted!.movement.id}::uuid`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`UPDATE "StockMovement" SET "totAmt" = 0 WHERE "id" = ${posted!.movement.id}::uuid`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM "StockMovement" WHERE "id" = ${posted!.movement.id}::uuid`).rejects.toThrow(/cannot be deleted/);
     
  });

  it('serialises concurrent OUT movements: stock never goes below zero', async () => {
    const item = await createItem(setup, { name: 'Contended' });
    await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: 5, unitPrice: '1' }] });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => post({ sarTyCd: '11', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] })));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(5);
    expect(await balanceOf(item.id)).toBe('0.000');
    expect(await ledgerSum(item.id)).toBe('0.000');
  });
});

describe('stock API (CMSR-43)', () => {
  it('lists balances (with never-moved items and low-stock flag), movements and one movement', async () => {
    const low = await createItem(setup, { name: 'Zz Low soda', safetyQty: '5' });
    const posted = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: low.id, qty: 3, unitPrice: '100' }] });

    const balances = await request(app).get('/api/v1/stock/balances').query({ q: 'Zz Low', lowOnly: 'true' }).set(setup.admin.auth).expect(200);
    expect(balances.body.data).toEqual([expect.objectContaining({ itemId: low.id, qty: '3.000', safetyQty: '5.00', low: true, warehouseName: 'Main warehouse' })]);
    const never = await createItem(setup, { name: 'Zz Never moved' });
    const all = await request(app).get('/api/v1/stock/balances').query({ q: 'Zz Never' }).set(setup.admin.auth).expect(200);
    expect(all.body.data).toEqual([expect.objectContaining({ itemId: never.id, qty: '0.000', low: false })]);

    const movements = await request(app).get('/api/v1/stock/movements').query({ itemId: low.id }).set(setup.admin.auth).expect(200);
    expect(movements.body).toMatchObject({ total: 1, data: [{ id: posted!.movement.id, sarTyCd: '06', direction: 'IN', sourceType: 'ADJUSTMENT', syncStatus: 'PENDING', lineCount: 1 }] });
    const filtered = await request(app).get('/api/v1/stock/movements').query({ itemId: low.id, sarTyCd: '11' }).set(setup.admin.auth).expect(200);
    expect(filtered.body.total).toBe(0);

    const detail = await request(app).get(`/api/v1/stock/movements/${posted!.movement.id}`).set(setup.admin.auth).expect(200);
    expect(detail.body.lines).toEqual([expect.objectContaining({ itemCd: low.itemCd, qty: '3.000', balanceAfter: '3.000', taxAmt: '45.76' })]);
    expect(detail.body.outbox.map((row: { endpoint: string }) => row.endpoint)).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster']);

    const warehouses = await request(app).get('/api/v1/stock/warehouses').set(setup.admin.auth).expect(200);
    expect(warehouses.body).toEqual([expect.objectContaining({ id: warehouseId, isDefault: true })]);
  });

  it('fills availableQty in the barcode lookup and the per-branch stock of an item', async () => {
    const item = await createItem(setup, { name: 'Barcoded', barcode: `BC${Date.now()}` });
    await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: '7.25', unitPrice: '1' }] });
    const lookup = await request(app).get('/api/v1/items/lookup').query({ barcode: (await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).barcode }).set(setup.admin.auth).expect(200);
    expect(lookup.body.availableQty).toBe('7.250');
    const stock = await request(app).get(`/api/v1/items/${item.id}/stock`).set(setup.admin.auth).expect(200);
    expect(stock.body).toEqual([{ branchId: setup.hq.id, branchName: setup.hq.name, bhfId: '00', quantity: '7.250' }]);
  });

  it('isolates companies: another company sees no balances and gets 404 for a movement', async () => {
    const item = await createItem(setup, { name: 'Private stock' });
    const posted = await post({ sarTyCd: '06', sourceType: 'ADJUSTMENT', lines: [{ itemId: item.id, qty: 1, unitPrice: '1' }] });
    const other = await createTestCompany('OTHER STOCK LTD');
    await request(app).get(`/api/v1/stock/movements/${posted!.movement.id}`).set(other.admin.auth).expect(404);
    const balances = await request(app).get('/api/v1/stock/balances').query({ q: 'Private stock' }).set(other.admin.auth).expect(200);
    expect(balances.body.total).toBe(0);
    await request(app).get('/api/v1/stock/balances').set({ ...other.admin.auth, 'x-branch-id': setup.hq.id }).expect(403);
  });
});

describe('stock adjustments (CMSR-44)', () => {
  const adjust = (body: Record<string, unknown>, auth = setup.admin.auth) => request(app).post('/api/v1/stock/adjustments').set(auth).send(body);

  it('posts an adjustment through the ledger with saveStockItems + saveStockMaster, audited with its reason', async () => {
    const item = await createItem(setup, { name: 'Adjusted', costPrice: '1200' });
    const added = await adjust({ sarTyCd: '06', reason: 'Found in back store', lines: [{ itemId: item.id, qty: 10 }] }).expect(201);
    expect(added.body).toMatchObject({ sarTyCd: '06', reason: 'Found in back store', totAmt: '12000.00', warehouseName: 'Main warehouse', lines: [{ itemCd: item.itemCd, qty: '10.000', balanceAfter: '10.000' }] });

    const broken = await adjust({ warehouseId, sarTyCd: '16', reason: 'Broken in store', lines: [{ itemId: item.id, qty: 2 }] }).expect(201);
    expect(broken.body.lines[0].balanceAfter).toBe('8.000');
    const movement = await prisma.stockMovement.findUniqueOrThrow({ where: { id: broken.body.movementId } });
    expect(movement).toMatchObject({ sourceType: 'ADJUSTMENT', sourceId: broken.body.id, registrationType: 'M', sarTyCd: '16', remark: 'Broken in store' });
    const rows = await outboxOf(movement.id);
    expect(rows.map((row) => [row.endpoint, row.dependsOn])).toEqual([
      ['/stock/saveStockItems', null],
      ['/stockMaster/saveStockMaster', rows[0]!.id],
    ]);
    expect(rows[0]!.payload).toMatchObject({ sarTyCd: '16', regTyCd: 'M', remark: 'Broken in store', itemList: [expect.objectContaining({ qty: 2, prc: 1200 })] });
    expect(rows[1]!.payload).toMatchObject({ itemCd: item.itemCd, rsdQty: 8 });
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'StockAdjustment', entityId: broken.body.id } });
    expect(audit).toMatchObject({ action: 'CREATE', reason: 'Broken in store', userId: setup.admin.user.id });

    const discarded = await adjust({ sarTyCd: '15', reason: 'Expired goods', lines: [{ itemId: item.id, qty: 1 }] }).expect(201);
    const history = await request(app).get('/api/v1/stock/adjustments').query({ type: '15' }).set(setup.admin.auth).expect(200);
    expect(history.body.data[0]).toMatchObject({ id: discarded.body.id, sarTyCd: '15', createdById: setup.admin.user.id });
  });

  it('rejects an outgoing adjustment beyond stock (422) and a missing or short reason (400)', async () => {
    const item = await createItem(setup, { name: 'Short' });
    const response = await adjust({ sarTyCd: '16', reason: 'Broken in store', lines: [{ itemId: item.id, qty: 1 }] }).expect(422);
    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await prisma.stockAdjustment.count({ where: { branchId: setup.hq.id, movement: { lines: { some: { itemId: item.id } } } } })).toBe(0);
    await adjust({ sarTyCd: '06', lines: [{ itemId: item.id, qty: 1 }] }).expect(400);
    await adjust({ sarTyCd: '06', reason: ' bad ', lines: [{ itemId: item.id, qty: 1 }] }).expect(400);
    await adjust({ sarTyCd: '05', reason: 'Not an adjustment type', lines: [{ itemId: item.id, qty: 1 }] }).expect(400);
    await adjust({ sarTyCd: '06', reason: 'Zero quantity', lines: [{ itemId: item.id, qty: 0 }] }).expect(400);
    const service = await createItem(setup, { name: 'Consulting', itemTyCd: 'SERVICE' });
    expect((await adjust({ sarTyCd: '06', reason: 'Service stock', lines: [{ itemId: service.id, qty: 1 }] }).expect(422)).body.error.code).toBe('SERVICE_HAS_NO_STOCK');
  });

  it('requires stock.adjust and an initialized device', async () => {
    const item = await createItem(setup, { name: 'Guarded' });
    const cashier = await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await adjust({ sarTyCd: '06', reason: 'Not allowed', lines: [{ itemId: item.id, qty: 1 }] }, cashier.auth).expect(403);
    const keeper = await createTestUser({ role: 'StockKeeper', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await adjust({ sarTyCd: '06', reason: 'Stock keeper adds', lines: [{ itemId: item.id, qty: 1 }] }, keeper.auth).expect(201);

    const bare = await createTestCompany('NO DEVICE STOCK LTD');
    const bareItem = await createItem(bare, { name: 'No device' });
    expect((await adjust({ sarTyCd: '06', reason: 'No device yet', lines: [{ itemId: bareItem.id, qty: 1 }] }, bare.admin.auth).expect(423)).body.error.code).toBe('DEVICE_NOT_INITIALIZED');
  });
});

describe('stock processing from the BOM (CMSR-44)', () => {
  it('consumes components (OUT 14) and produces the finished item (IN 05) at the BOM cost, in one transaction', async () => {
    const bread = await createItem(setup, { name: 'Bread', itemTyCd: 'FINISHED_PRODUCT', costPrice: '0' });
    const flour = await createItem(setup, { name: 'Flour', qtyUnitCd: 'KG', costPrice: '1200' });
    const yeast = await createItem(setup, { name: 'Yeast', qtyUnitCd: 'KG', costPrice: '5000' });
    await request(app).put(`/api/v1/items/${bread.id}/components`).set(setup.admin.auth).send({ components: [{ componentItemId: flour.id, qty: '0.5' }, { componentItemId: yeast.id, qty: '0.01' }] }).expect(200);
    await request(app).post('/api/v1/stock/adjustments').set(setup.admin.auth).send({ sarTyCd: '06', reason: 'Opening stock', lines: [{ itemId: flour.id, qty: 10 }, { itemId: yeast.id, qty: 1 }] }).expect(201);

    const result = await request(app).post('/api/v1/stock/processing').set(setup.admin.auth).send({ parentItemId: bread.id, qty: 4 }).expect(201);
    // 0.5 × 1200 + 0.01 × 5000 = 650.00 per loaf
    expect(result.body.unitCost).toBe('650.00');
    expect(result.body.consumed).toMatchObject({ sarTyCd: '14', direction: 'OUT', sourceType: 'PROCESSING', sourceId: result.body.processingId });
    expect(result.body.consumed.lines.map((line: { itemCd: string; qty: string; balanceAfter: string }) => [line.itemCd, line.qty, line.balanceAfter])).toEqual([
      [flour.itemCd, '2.000', '8.000'],
      [yeast.itemCd, '0.040', '0.960'],
    ]);
    expect(result.body.produced).toMatchObject({ sarTyCd: '05', direction: 'IN', totAmt: '2600.00', lines: [expect.objectContaining({ itemCd: bread.itemCd, qty: '4.000', unitPrice: '650.00', balanceAfter: '4.000' })] });
    expect(result.body.produced.sarNo).toBe(result.body.consumed.sarNo + 1);

    const consumedRows = await outboxOf(result.body.consumed.id);
    const producedRows = await outboxOf(result.body.produced.id);
    expect(consumedRows.map((row) => row.endpoint)).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster', '/stockMaster/saveStockMaster']);
    expect(producedRows.map((row) => row.endpoint)).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster']);
    expect(producedRows[0]!.id > consumedRows[2]!.id).toBe(true);
    expect(await prisma.auditLog.count({ where: { entity: 'StockProcessing', entityId: result.body.processingId } })).toBe(1);
  });

  it('rejects the whole run when a component is short, and a parent without a BOM', async () => {
    const juice = await createItem(setup, { name: 'Juice', itemTyCd: 'FINISHED_PRODUCT' });
    const fruit = await createItem(setup, { name: 'Fruit', qtyUnitCd: 'KG' });
    const sugar = await createItem(setup, { name: 'Sugar', qtyUnitCd: 'KG' });
    await request(app).put(`/api/v1/items/${juice.id}/components`).set(setup.admin.auth).send({ components: [{ componentItemId: fruit.id, qty: '1' }, { componentItemId: sugar.id, qty: '0.1' }] }).expect(200);
    await request(app).post('/api/v1/stock/adjustments').set(setup.admin.auth).send({ sarTyCd: '06', reason: 'Opening stock', lines: [{ itemId: fruit.id, qty: 1 }] }).expect(201);
    const before = await prisma.stockMovement.count({ where: { branchId: setup.hq.id } });

    const short = await request(app).post('/api/v1/stock/processing').set(setup.admin.auth).send({ parentItemId: juice.id, qty: 2 }).expect(422);
    expect(short.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(short.body.error.details.lines.map((line: { itemCd: string }) => line.itemCd)).toEqual([fruit.itemCd, sugar.itemCd]);
    expect(await prisma.stockMovement.count({ where: { branchId: setup.hq.id } })).toBe(before);
    expect(await balanceOf(fruit.id)).toBe('1.000');

    const plain = await createItem(setup, { name: 'No recipe', itemTyCd: 'FINISHED_PRODUCT' });
    expect((await request(app).post('/api/v1/stock/processing').set(setup.admin.auth).send({ parentItemId: plain.id, qty: 1 }).expect(422)).body.error.code).toBe('BOM_EMPTY');
  });
});
