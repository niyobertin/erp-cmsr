import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnSent } from '../../lib/outbox/outbox.processor.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { IMPORT_SOURCE_TYPE, UPDATE_IMPORT_ITEMS_PATH, markImportSent } from './imports.onSent.js';

const app = createApp();
let server: Server;
let simUrl: string;
let setup: Awaited<ReturnType<typeof createTestCompany>> & { deviceId: string };

const api = {
  sync: () => request(app).post('/api/v1/rra/sync/imports').set(setup.admin.auth).send({}),
  map: (id: string, body: Record<string, unknown>, auth = setup.admin.auth) => request(app).post(`/api/v1/imports/${id}/map`).set(auth).send(body),
  approve: (id: string, body: Record<string, unknown> = {}, auth = setup.admin.auth) => request(app).post(`/api/v1/imports/${id}/approve`).set(auth).send(body),
  cancel: (id: string, body: Record<string, unknown> = { remark: 'Wrong consignment' }, auth = setup.admin.auth) => request(app).post(`/api/v1/imports/${id}/cancel`).set(auth).send(body),
};
const deliver = () => processDeviceOutbox(setup.deviceId, createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined }));
const simState = async () => (await request(simUrl).get('/__sim/state')).body.find((row: { tin: string }) => row.tin === setup.company.tin);

/** The declaration of the VSDC simulator: 1 200 KG, 2 500 USD × 1 300 = 3 250 000 RWF, waiting. */
let imported: { id: string };
const freshImport = async () => {
  await prisma.importItem.deleteMany({ where: { companyId: setup.company.id } });
  await prisma.syncState.deleteMany({ where: { kind: `imports:${setup.hq.id}` } });
  await api.sync().expect(200);
  imported = await prisma.importItem.findFirstOrThrow({ where: { companyId: setup.company.id } });
};
const kgItem = (name = 'Baked beans kg') => createSaleItem(setup.company.id, { name, qtyUnitCd: 'KG', taxTyCd: 'A' });

beforeAll(async () => {
  await seedSaleCodeLists();
  registerOnSent(IMPORT_SOURCE_TYPE, markImportSent);
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
// A company (and so a TIN and a simulated device) per test: the simulator keeps the status it was told.
beforeEach(async () => {
  const company = await createTestCompany('IMPORT DECISIONS LTD');
  const device = await prisma.device.create({ data: { branchId: company.hq.id, deviceSerial: `imp-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(company.admin.auth).send({}).expect(200);
  setup = { ...company, deviceId: device.id };
  await freshImport();
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('map, approve and cancel imports (CMSR-67, T24)', () => {
  it('maps a line to an item with its landed cost; a unit mismatch needs a conversion factor', async () => {
    const bag = await createSaleItem(setup.company.id, { name: 'Beans 25kg bag', qtyUnitCd: 'BG', taxTyCd: 'A' });
    const needs = await api.map(imported.id, { itemId: bag.id, landedCost: '3500000' }).expect(422);
    expect(needs.body.error).toMatchObject({ code: 'UNIT_CONVERSION_REQUIRED', details: { declaredUnit: 'KG', itemUnit: 'BG', field: 'conversionFactor' } });
    const done = await api.map(imported.id, { itemId: bag.id, landedCost: '3500000', conversionFactor: 0.04 }).expect(200);
    expect(done.body).toMatchObject({ mappedItemId: bag.id, landedCost: '3500000.00', unitConversion: '0.04', statusCd: '2', warehouseId: expect.any(String) });
    const kg = await kgItem();
    const same = await api.map(imported.id, { itemId: kg.id, landedCost: '3400000.50' }).expect(200); // same unit: no factor needed, re-mapping allowed before approval
    expect(same.body).toMatchObject({ mappedItemId: kg.id, landedCost: '3400000.50', unitConversion: '1' });
  });

  it('validates the mapping: item, cost and warehouse', async () => {
    const kg = await kgItem();
    expect((await api.map(imported.id, { itemId: randomUUID(), landedCost: '100' }).expect(404)).body.error.code).toBe('ITEM_NOT_FOUND');
    await api.map(imported.id, { itemId: kg.id, landedCost: '0' }).expect(400);
    await api.map(imported.id, { itemId: kg.id, landedCost: '-5' }).expect(400);
    await api.map(imported.id, { itemId: kg.id, landedCost: '10.123' }).expect(400);
    expect((await api.map(imported.id, { itemId: kg.id, landedCost: '100', warehouseId: randomUUID() }).expect(404)).body.error.code).toBe('WAREHOUSE_NOT_FOUND');
    const service = await createSaleItem(setup.company.id, { name: 'Clearing service', itemTyCd: 'SERVICE', qtyUnitCd: 'KG' });
    expect((await api.map(imported.id, { itemId: service.id, landedCost: '100' }).expect(422)).body.error.code).toBe('ITEM_NOT_STOCKED');
    const off = await kgItem('Deactivated beans');
    await prisma.item.update({ where: { id: off.id }, data: { active: false } });
    expect((await api.map(imported.id, { itemId: off.id, landedCost: '100' }).expect(422)).body.error.code).toBe('ITEM_INACTIVE');
  });

  it('refuses to approve a line that is not mapped', async () => {
    const res = await api.approve(imported.id).expect(422);
    expect(res.body.error.code).toBe('IMPORT_NOT_MAPPED');
    expect((await prisma.importItem.findUniqueOrThrow({ where: { id: imported.id } })).statusCd).toBe('2');
    expect(await prisma.outbox.count({ where: { sourceId: imported.id } })).toBe(0);
  });

  it('approves: status 3 and stock in at the landed cost, RRA told first (status 3 with the item codes), then the stock messages', async () => {
    const kg = await kgItem();
    await api.map(imported.id, { itemId: kg.id, landedCost: '3250000' }).expect(200);
    const res = await api.approve(imported.id, { remark: 'Cleared at customs' }).expect(200);
    expect(res.body).toMatchObject({ statusCd: '3', statusLabel: 'Approved', remark: 'Cleared at customs', syncStatus: 'PENDING' });

    // Stock rose by the declared 1 200 KG at 3 250 000 / 1 200 = 2 708.33 per KG: avgCost and quantity.
    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: kg.id } });
    expect(balance.qty.toFixed(3)).toBe('1200.000');
    expect(balance.avgCost.toFixed(2)).toBe('2708.33');
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { sourceType: 'IMPORT', sourceId: imported.id }, include: { lines: true } });
    expect(movement.sarTyCd).toBe('01');

    // Outbox: updateImportItems first, then saveStockItems and saveStockMaster behind it.
    const update = await prisma.outbox.findFirstOrThrow({ where: { deviceId: setup.deviceId, endpoint: UPDATE_IMPORT_ITEMS_PATH, sourceId: imported.id } });
    const rows = await prisma.outbox.findMany({ where: { deviceId: setup.deviceId, id: { gte: update.id } }, orderBy: { id: 'asc' } });
    expect(rows.map((row) => row.endpoint).filter((e) => e !== '/stockMaster/saveStockMaster')).toEqual([UPDATE_IMPORT_ITEMS_PATH, '/stock/saveStockItems']);
    expect(update.payload).toMatchObject({
      taskCd: '2239078', dclDe: '20261120', itemSeq: 1, hsCd: '20055900000', itemClsCd: kg.itemClsCd, itemCd: kg.itemCd, imptItemSttsCd: '3', remark: 'Cleared at customs',
      modrId: expect.any(String), modrNm: expect.any(String),
    });
    const stockIo = rows.find((row) => row.endpoint === '/stock/saveStockItems')!;
    expect(stockIo.dependsOn).toBe(update.id);
    expect(update.id < stockIo.id).toBe(true);

    // Delivered: the VSDC answers 000 to the status update and has the stock.
    await deliver();
    const state = await simState();
    expect(state.importStatus['2239078:20261120:1']).toBe('3');
    expect(state.stockMaster[kg.itemCd]).toBe(1200);
    expect((await prisma.importItem.findUniqueOrThrow({ where: { id: imported.id } })).syncStatus).toBe('SENT');
  });

  it('uses the converted quantity for the stock and the unit cost', async () => {
    const bag = await createSaleItem(setup.company.id, { name: 'Beans bag', qtyUnitCd: 'BG', taxTyCd: 'A' });
    await api.map(imported.id, { itemId: bag.id, landedCost: '3000000', conversionFactor: 0.04 }).expect(200); // 1 200 KG × 0.04 = 48 bags
    await api.approve(imported.id).expect(200);
    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: bag.id } });
    expect(balance.qty.toFixed(3)).toBe('48.000');
    expect(balance.avgCost.toFixed(2)).toBe('62500.00'); // 3 000 000 / 48
  });

  it('cancels: status 4 sent to RRA, no stock moves, a reason is required', async () => {
    await api.cancel(imported.id, {}).expect(400);
    await api.cancel(imported.id, { remark: 'ab' }).expect(400);
    const stockBefore = await prisma.stockMovement.count({ where: { sourceType: 'IMPORT', sourceId: imported.id } });
    const res = await api.cancel(imported.id).expect(200);
    expect(res.body).toMatchObject({ statusCd: '4', statusLabel: 'Cancelled', remark: 'Wrong consignment', syncStatus: 'PENDING' });
    expect(await prisma.stockMovement.count({ where: { sourceType: 'IMPORT', sourceId: imported.id } })).toBe(stockBefore);
    const rows = await prisma.outbox.findMany({ where: { sourceId: imported.id }, orderBy: { id: 'asc' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({ taskCd: '2239078', dclDe: '20261120', itemSeq: 1, imptItemSttsCd: '4', remark: 'Wrong consignment' });
    await deliver();
    expect((await simState()).importStatus['2239078:20261120:1']).toBe('4');
    expect((await prisma.importItem.findUniqueOrThrow({ where: { id: imported.id } })).syncStatus).toBe('SENT');
  });

  it('a decision is final: nothing can be mapped, approved or cancelled twice, and a later sync keeps it', async () => {
    const kg = await kgItem();
    await api.map(imported.id, { itemId: kg.id, landedCost: '3250000' }).expect(200);
    await api.approve(imported.id).expect(200);
    for (const attempt of [api.map(imported.id, { itemId: kg.id, landedCost: '1' }), api.approve(imported.id), api.cancel(imported.id)]) {
      expect((await attempt.expect(409)).body.error.code).toBe('IMPORT_ALREADY_DECIDED');
    }
    await api.sync().expect(200); // RRA still says waiting: our approval stays
    expect((await prisma.importItem.findUniqueOrThrow({ where: { id: imported.id } })).statusCd).toBe('3');
    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: kg.id } })).qty.toFixed(3)).toBe('1200.000');
  });

  it('two approvals racing put the goods into stock exactly once', async () => {
    const kg = await kgItem();
    await api.map(imported.id, { itemId: kg.id, landedCost: '3250000' }).expect(200);
    const results = await Promise.all([api.approve(imported.id), api.approve(imported.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: kg.id } })).qty.toFixed(3)).toBe('1200.000');
    expect(await prisma.stockMovement.count({ where: { sourceType: 'IMPORT', sourceId: imported.id } })).toBe(1);
  });

  it('is audited, restricted to imports.manage, and invisible to other companies', async () => {
    const kg = await kgItem();
    await api.map(imported.id, { itemId: kg.id, landedCost: '3250000' }).expect(200);
    await api.approve(imported.id).expect(200);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'ImportItem', entityId: imported.id }, orderBy: { id: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['UPDATE', 'UPDATE']);
    expect(logs[1]).toMatchObject({ userId: setup.admin.user.id, before: { statusCd: '2' }, after: { statusCd: '3', qty: '1200.000' } });

    await freshImport();
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    for (const user of [cashier, auditor]) {
      await api.map(imported.id, { itemId: kg.id, landedCost: '1' }, user.auth).expect(403);
      await api.approve(imported.id, {}, user.auth).expect(403);
      await api.cancel(imported.id, { remark: 'nope nope' }, user.auth).expect(403);
    }
    const stranger = await createTestCompany('OTHER IMPORT CO');
    await api.cancel(imported.id, { remark: 'not yours' }, stranger.admin.auth).expect(404);
  });
});
