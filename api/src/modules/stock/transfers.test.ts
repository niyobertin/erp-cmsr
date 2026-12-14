import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, processDeviceOutbox } from '../../lib/outbox/outbox.processor.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';

const app = createApp();
let server: Server;
let simUrl: string;
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let second: { id: string; bhfId: string };
let hqDevice: string;
let secondDevice: string;
let keeper: Awaited<ReturnType<typeof createTestUser>>; // stock keeper of both branches
let item: Awaited<ReturnType<typeof createSaleItem>>;

const as = (branchId: string, user = keeper) => ({ ...user.auth, 'x-branch-id': branchId });
const send = (body: Record<string, unknown>, branchId = setup.hq.id) => request(app).post('/api/v1/stock/transfers').set(as(branchId)).send(body);
const receive = (id: string, body: Record<string, unknown>, branchId = second.id) => request(app).post(`/api/v1/stock/transfers/${id}/receive`).set(as(branchId)).send(body);
const deliver = (deviceId: string) => processDeviceOutbox(deviceId, createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined }));
const qty = async (branchId: string, itemId: string) => {
  const rows = await prisma.stockBalance.findMany({ where: { itemId, warehouse: { branchId } } });
  return rows.reduce((sum, row) => sum + Number(row.qty), 0);
};

/** Puts `n` units of the item into HQ stock at the given unit cost (adjustment 06 prices at the item's cost). */
async function stockHq(n: number, cost = '800') {
  await prisma.item.update({ where: { id: item.id }, data: { costPrice: cost } });
  await request(app).post('/api/v1/stock/adjustments').set(as(setup.hq.id)).send({ sarTyCd: '06', reason: 'Opening stock for transfers', lines: [{ itemId: item.id, qty: n }] }).expect(201);
}

beforeAll(async () => {
  await seedSaleCodeLists();
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  setup = await createTestCompany('TRANSFERS LTD');
  second = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '01', name: 'Second branch' }, select: { id: true, bhfId: true } });
  const make = async (branchId: string) => {
    const device = await prisma.device.create({ data: { branchId, deviceSerial: `trf-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
    await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(setup.admin.auth).send({}).expect(200);
    return device.id;
  };
  hqDevice = await make(setup.hq.id);
  secondDevice = await make(second.id);
  keeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id, second.id] });
  item = await createSaleItem(setup.company.id, { name: 'Sugar 50kg', taxTyCd: 'A' });
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('inter-branch stock transfers (CMSR-46)', () => {
  it('send posts movement 13 with our TIN and the receiving branch, and takes the stock out of the sender only', async () => {
    await stockHq(100);
    const res = await send({ toBranchId: second.id, note: 'Weekly top-up', lines: [{ itemId: item.id, qty: 40 }] }).expect(201);
    expect(res.body).toMatchObject({ status: 'SENT', fromBranchName: setup.hq.name, toBranchName: 'Second branch', note: 'Weekly top-up', hasDiscrepancy: false, seenOnRraAt: null });
    expect(res.body.lines).toEqual([expect.objectContaining({ itemId: item.id, sentQty: '40.000', receivedQty: null, difference: null, unitCost: '800.00' })]);
    expect(await qty(setup.hq.id, item.id)).toBe(60);
    expect(await qty(second.id, item.id)).toBe(0); // in transit

    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { sourceType: 'TRANSFER', sourceId: res.body.id }, include: { lines: true } });
    expect(movement).toMatchObject({ sarTyCd: '13', branchId: setup.hq.id, custTin: setup.company.tin, custBhfId: '01', registrationType: 'M' });
    expect(res.body.sarNo).toBe(movement.sarNo);
    // Reported to RRA: saveStockItems (with the receiving branch) and the sender's stock master.
    const rows = await prisma.outbox.findMany({ where: { deviceId: hqDevice, sourceId: movement.id }, orderBy: { id: 'asc' } });
    expect(rows[0]!.endpoint).toBe('/stock/saveStockItems');
    expect(rows[0]!.payload).toMatchObject({ sarTyCd: '13', custTin: setup.company.tin, custBhfId: '01', totItemCnt: 1 });
    const master = await prisma.outbox.findMany({ where: { deviceId: hqDevice, endpoint: '/stockMaster/saveStockMaster' } });
    expect(master.some((row) => (row.payload as { rsdQty?: number }).rsdQty === 60)).toBe(true);
  });

  it('receive posts movement 04 at the sender\'s unit cost; both branches report stock and master to RRA', async () => {
    await stockHq(100, '800');
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 40 }] }).expect(201)).body;
    // The receiver already holds some at another cost: the transfer moves its weighted average.
    await prisma.item.update({ where: { id: item.id }, data: { costPrice: '1000' } });
    await request(app).post('/api/v1/stock/adjustments').set(as(second.id)).send({ sarTyCd: '06', reason: 'Existing stock at branch two', lines: [{ itemId: item.id, qty: 10 }] }).expect(201);

    const res = await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 40 }] }).expect(200);
    expect(res.body).toMatchObject({ status: 'RECEIVED', hasDiscrepancy: false, receivedBy: expect.any(String), receivedAt: expect.any(String) });
    expect(res.body.lines[0]).toMatchObject({ sentQty: '40.000', receivedQty: '40.000', difference: '0.000' });
    expect(await qty(second.id, item.id)).toBe(50);
    expect(await qty(setup.hq.id, item.id)).toBe(60);

    const incoming = await prisma.stockMovement.findFirstOrThrow({ where: { sourceType: 'TRANSFER', sourceId: sent.id, sarTyCd: '04' }, include: { lines: true } });
    expect(incoming).toMatchObject({ branchId: second.id, custTin: setup.company.tin, custBhfId: '00' });
    expect(incoming.lines[0]!.unitCost.toFixed(2)).toBe('800.00');
    // (10 × 1000 + 40 × 800) / 50 = 840: booked at the sender's cost, not the receiver's.
    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id, warehouse: { branchId: second.id } } })).avgCost.toFixed(2)).toBe('840.00');

    const receiverRows = await prisma.outbox.findMany({ where: { deviceId: secondDevice, sourceId: incoming.id } });
    expect(receiverRows.map((row) => row.endpoint).sort()).toEqual(['/stock/saveStockItems', '/stockMaster/saveStockMaster']);
    expect(receiverRows.find((row) => row.endpoint === '/stock/saveStockItems')!.payload).toMatchObject({ sarTyCd: '04', custBhfId: '00' });

    // Delivered: RRA holds both sides.
    await deliver(hqDevice);
    await deliver(secondDevice);
    const state = (await request(simUrl).get('/__sim/state')).body.filter((row: { tin: string }) => row.tin === setup.company.tin);
    const byBhf = Object.fromEntries(state.map((row: { bhfId: string; stockMaster: Record<string, number> }) => [row.bhfId, row.stockMaster[item.itemCd]]));
    expect(byBhf).toMatchObject({ '00': 60, '01': 50 });
  });

  it('a short delivery is recorded per line (DISCREPANCY) and books only what arrived', async () => {
    await stockHq(100);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 40 }] }).expect(201)).body;
    const res = await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 36 }] }).expect(200);
    expect(res.body).toMatchObject({ status: 'DISCREPANCY', hasDiscrepancy: true });
    expect(res.body.lines[0]).toMatchObject({ sentQty: '40.000', receivedQty: '36.000', difference: '4.000' });
    expect(await qty(second.id, item.id)).toBe(36);
    // Visible in the lists of both branches.
    const out = await request(app).get('/api/v1/stock/transfers?direction=out&status=DISCREPANCY').set(as(setup.hq.id)).expect(200);
    const incoming = await request(app).get('/api/v1/stock/transfers?direction=in').set(as(second.id)).expect(200);
    expect(out.body.data.map((t: { id: string }) => t.id)).toEqual([sent.id]);
    expect(incoming.body.data[0]).toMatchObject({ id: sent.id, hasDiscrepancy: true });
    expect(incoming.body.total).toBe(1);
    // Nothing came in from the outgoing side's point of view.
    expect((await request(app).get('/api/v1/stock/transfers?direction=in').set(as(setup.hq.id)).expect(200)).body.total).toBe(0);
  });

  it('nothing arrived at all: DISCREPANCY and no incoming movement', async () => {
    await stockHq(20);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 5 }] }).expect(201)).body;
    const res = await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 0 }] }).expect(200);
    expect(res.body.status).toBe('DISCREPANCY');
    expect(await prisma.stockMovement.count({ where: { sourceType: 'TRANSFER', sourceId: sent.id, sarTyCd: '04' } })).toBe(0);
    expect(await qty(second.id, item.id)).toBe(0);
  });

  it('refuses to send more than is in stock, to its own branch, to a deactivated or foreign branch, and services', async () => {
    await stockHq(10);
    const over = await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 11 }] }).expect(422);
    expect(over.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await qty(setup.hq.id, item.id)).toBe(10);
    expect((await send({ toBranchId: setup.hq.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(422)).body.error.code).toBe('TRANSFER_SAME_BRANCH');
    const stranger = await createTestCompany('OTHER TRANSFERS CO');
    expect((await send({ toBranchId: stranger.hq.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(404)).body.error.code).toBe('BRANCH_NOT_FOUND');
    const service = await createSaleItem(setup.company.id, { name: 'Delivery fee', itemTyCd: 'SERVICE' });
    expect((await send({ toBranchId: second.id, lines: [{ itemId: service.id, qty: 1 }] }).expect(422)).body.error.code).toBe('SERVICE_HAS_NO_STOCK');
    await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 1 }, { itemId: item.id, qty: 2 }] }).expect(400);
    await send({ toBranchId: second.id, lines: [] }).expect(400);
    await prisma.branch.update({ where: { id: second.id }, data: { active: false } });
    expect((await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(422)).body.error.code).toBe('BRANCH_INACTIVE');
  });

  it('validates the receipt: every line, never more than was sent, only the receiving branch, once', async () => {
    await stockHq(50);
    const other = await createSaleItem(setup.company.id, { name: 'Rice', taxTyCd: 'A' });
    await prisma.item.update({ where: { id: other.id }, data: { costPrice: '500' } });
    await request(app).post('/api/v1/stock/adjustments').set(as(setup.hq.id)).send({ sarTyCd: '06', reason: 'Rice opening stock', lines: [{ itemId: other.id, qty: 50 }] }).expect(201);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 10 }, { itemId: other.id, qty: 10 }] }).expect(201)).body;

    expect((await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 10 }] }).expect(422)).body.error.code).toBe('TRANSFER_LINES_MISSING');
    const exceeds = await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 11 }, { itemId: other.id, receivedQty: 10 }] }).expect(422);
    expect(exceeds.body.error).toMatchObject({ code: 'RECEIVED_EXCEEDS_SENT', details: { sentQty: '10.000' } });
    expect((await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 1 }, { itemId: randomUUID(), receivedQty: 1 }] }).expect(422)).body.error.code).toBe('TRANSFER_LINE_INVALID');
    await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 1 }, { itemId: item.id, receivedQty: 1 }] }).expect(422);
    await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: -1 }, { itemId: other.id, receivedQty: 1 }] }).expect(400);
    // The sending branch cannot receive its own transfer.
    expect((await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 10 }, { itemId: other.id, receivedQty: 10 }] }, setup.hq.id).expect(404)).body.error.code).toBe('TRANSFER_NOT_FOUND');
    expect(await qty(second.id, item.id)).toBe(0);

    const ok = { lines: [{ itemId: item.id, receivedQty: 10 }, { itemId: other.id, receivedQty: 10 }] };
    await receive(sent.id, ok).expect(200);
    expect((await receive(sent.id, ok).expect(409)).body.error.code).toBe('TRANSFER_ALREADY_RECEIVED');
    expect(await qty(second.id, item.id)).toBe(10);
  });

  it('two receipts racing book the goods exactly once', async () => {
    await stockHq(30);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 10 }] }).expect(201)).body;
    const body = { lines: [{ itemId: item.id, receivedQty: 10 }] };
    const results = await Promise.all([receive(sent.id, body), receive(sent.id, body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await qty(second.id, item.id)).toBe(10);
    expect(await prisma.stockMovement.count({ where: { sourceType: 'TRANSFER', sourceId: sent.id, sarTyCd: '04' } })).toBe(1);
  });

  it('marks a transfer "seen on RRA" once RRA lists the sender\'s movement for the receiving branch', async () => {
    await stockHq(30);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 10 }] }).expect(201)).body;
    const none = await request(app).post('/api/v1/stock/transfers/sync').set(as(second.id)).send({}).expect(200);
    expect(none.body).toMatchObject({ resultCd: '001', seen: 0 }); // RRA has not got the movement yet
    expect((await request(app).get(`/api/v1/stock/transfers/${sent.id}`).set(as(second.id)).expect(200)).body.seenOnRraAt).toBeNull();

    await deliver(hqDevice); // the sender's saveStockItems reaches RRA
    const seen = await request(app).post('/api/v1/stock/transfers/sync').set(as(second.id)).send({}).expect(200);
    expect(seen.body).toMatchObject({ resultCd: '000', seen: 1 });
    expect((await request(app).get(`/api/v1/stock/transfers/${sent.id}`).set(as(second.id)).expect(200)).body.seenOnRraAt).toEqual(expect.any(String));
    // A second look finds nothing new to mark.
    expect((await request(app).post('/api/v1/stock/transfers/sync').set(as(second.id)).send({}).expect(200)).body.seen).toBe(0);
  });

  it('lists destinations, is audited, and is limited to stock.transfer and the right branches', async () => {
    const destinations = await request(app).get('/api/v1/stock/transfers/destinations').set(as(setup.hq.id)).expect(200);
    expect(destinations.body.data).toEqual([{ id: second.id, bhfId: '01', name: 'Second branch' }]);
    await stockHq(20);
    const sent = (await send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 5 }] }).expect(201)).body;
    await receive(sent.id, { lines: [{ itemId: item.id, receivedQty: 5 }] }).expect(200);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'StockTransfer', entityId: sent.id }, orderBy: { id: 'asc' } });
    expect(logs.map((l) => [l.action, l.userId])).toEqual([['CREATE', keeper.user.id], ['UPDATE', keeper.user.id]]);
    expect(logs[1]!.after).toMatchObject({ status: 'RECEIVED' });

    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).post('/api/v1/stock/transfers').set(as(setup.hq.id, cashier)).send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(403);
    await request(app).get('/api/v1/stock/transfers').set(as(setup.hq.id, cashier)).expect(403);
    await request(app).get('/api/v1/stock/transfers').set(as(setup.hq.id, auditor)).expect(200);
    await request(app).post('/api/v1/stock/transfers').set(as(setup.hq.id, auditor)).send({ toBranchId: second.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(403);
    // A transfer is invisible to a branch that is neither sender nor receiver.
    const third = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '02', name: 'Third branch' } });
    const thirdUser = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [third.id] });
    await request(app).get(`/api/v1/stock/transfers/${sent.id}`).set(as(third.id, thirdUser)).expect(404);
    const stranger = await createTestCompany('OTHER TRANSFER VIEW CO');
    await request(app).get(`/api/v1/stock/transfers/${sent.id}`).set(stranger.admin.auth).expect(404);
  });
});
