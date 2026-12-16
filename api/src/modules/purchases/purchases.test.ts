import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnSent } from '../../lib/outbox/outbox.processor.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { PURCHASE_SOURCE_TYPE, SAVE_PURCHASES_PATH, markPurchaseSent } from './purchases.onSent.js';

const app = createApp();
let server: Server;
let simUrl: string;

type Setup = Awaited<ReturnType<typeof createTestCompany>> & { deviceId: string };

async function companyWithDevice(name: string): Promise<Setup> {
  const setup = await createTestCompany(name);
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `pur-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(setup.admin.auth).send({}).expect(200);
  return { ...setup, deviceId: device.id };
}

const sync = (setup: Setup) => request(app).post('/api/v1/purchases/incoming/sync').set(setup.admin.auth).send({});
const list = (setup: Setup, status = '') => request(app).get(`/api/v1/purchases/incoming?status=${status}`).set(setup.admin.auth);

async function sendOutbox(setup: Setup) {
  await processDeviceOutbox(setup.deviceId, createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined }));
}

let setup: Setup;

beforeAll(async () => {
  await seedSaleCodeLists();
  registerOnSent(PURCHASE_SOURCE_TYPE, markPurchaseSent);
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setup = await companyWithDevice('PURCHASE INBOX LTD');
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('RRA incoming purchases (CMSR-62, T22)', () => {
  it('pulls the purchases RRA holds for the branch once; a re-sync ignores duplicates', async () => {
    // Before the first pull: no request date saved yet.
    const never = await request(app).get('/api/v1/purchases/incoming/sync-state').set(setup.admin.auth).expect(200);
    expect(never.body).toEqual({ lastReqDt: '20180101000000', lastSyncAt: null, lastResultCd: null, lastResultMsg: null });
    const first = await sync(setup).expect(200);
    expect(first.body).toMatchObject({ resultCd: '000', received: 1, duplicates: 0 });
    expect((await sync(setup).expect(200)).body).toMatchObject({ resultCd: '001', received: 0 });
    await prisma.syncState.update({ where: { kind: `purchases:${setup.hq.id}` }, data: { lastReqDt: '20180101000000' } });
    expect((await sync(setup).expect(200)).body).toMatchObject({ received: 0, duplicates: 1 });

    // The saved request date moved to the time of the pull, and the date filters narrow the list.
    const pulled = (await request(app).get('/api/v1/purchases/incoming/sync-state').set(setup.admin.auth).expect(200)).body;
    expect(pulled.lastReqDt).toMatch(/^\d{14}$/);
    expect(pulled.lastReqDt > '20180101000000').toBe(true);
    expect(pulled.lastSyncAt).toBeTruthy();
    expect((await request(app).get('/api/v1/purchases/incoming?from=2999-01-01').set(setup.admin.auth).expect(200)).body.total).toBe(0);
    expect((await request(app).get('/api/v1/purchases/incoming?from=2026-12-01&to=2026-12-31').set(setup.admin.auth).expect(200)).body.total).toBe(1);
    expect((await request(app).get('/api/v1/purchases?from=2999-01-01').set(setup.admin.auth).expect(200)).body.total).toBe(0);
    const rows = await list(setup, 'NEW').expect(200);
    expect(rows.body).toMatchObject({ total: 1, data: [{ spplrTin: '999991111', spplrInvcNo: 2, totAmt: '7000.00', totTaxAmt: '1067.80', itemCount: 1, status: 'NEW' }] });
  });

  it('requires every line to be mapped, then accepts: stock in at cost excl. VAT, savePurchases first, mapping remembered', async () => {
    const { body: page } = await list(setup, 'NEW');
    const id = page.data[0].id as string;
    const detail = await request(app).get(`/api/v1/purchases/incoming/${id}`).set(setup.admin.auth).expect(200);
    expect(detail.body.lines).toEqual([expect.objectContaining({ itemSeq: 1, itemCd: 'RW1NTXU0000001', qty: '2.000', unitPrice: '3500.00', mappedItem: null })]);

    const missing = await request(app).post(`/api/v1/purchases/incoming/${id}/accept`).set(setup.admin.auth).send({}).expect(422);
    expect(missing.body.error).toMatchObject({ code: 'ITEM_MAPPING_REQUIRED', details: { itemSeqs: [1] } });

    const juice = await createSaleItem(setup.company.id, { name: 'Our juice', defaultPrice: '5000' });
    const accepted = await request(app).post(`/api/v1/purchases/incoming/${id}/accept`).set(setup.admin.auth).send({ lines: [{ itemSeq: 1, itemId: juice.id }] }).expect(200);
    expect(accepted.body).toMatchObject({ status: 'ACCEPTED', purchaseInvcNo: 1, lines: [{ mappedItem: { id: juice.id } }] });

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: accepted.body.purchaseId }, include: { lines: true } });
    expect(purchase).toMatchObject({ status: 'APPROVED', invcNo: 1, registrationType: 'A', spplrTin: '999991111', spplrInvcNo: 2n, purchaseNo: '1' });
    expect(purchase.totalAmount.toFixed(2)).toBe('7000.00');
    const supplier = await prisma.supplier.findFirstOrThrow({ where: { companyId: setup.company.id, tin: '999991111' } });
    expect(supplier.name).toBe('SYNTHETIC SUPPLIER LTD');
    expect(await prisma.supplierItemMap.findUnique({ where: { supplierId_supplierItemCd: { supplierId: supplier.id, supplierItemCd: 'RW1NTXU0000001' } } })).toMatchObject({ itemId: juice.id });

    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: juice.id } });
    expect(balance.qty.toFixed(3)).toBe('2.000');
    expect(balance.avgCost.toFixed(2)).toBe('2966.10'); // (7000 − 1067.80) / 2

    const outbox = await prisma.outbox.findMany({ where: { deviceId: setup.deviceId, endpoint: { not: '/branches/saveBrancheUsers' } }, orderBy: { id: 'asc' } });
    expect(outbox.map((row) => row.endpoint)).toEqual([SAVE_PURCHASES_PATH, '/stock/saveStockItems', '/stockMaster/saveStockMaster']);
    expect(outbox[0]!.payload).toMatchObject({
      invcNo: 1, orgInvcNo: 0, spplrTin: '999991111', spplrBhfId: '00', spplrInvcNo: 2, regTyCd: 'A', pchsTyCd: 'N', rcptTyCd: 'P', pmtTyCd: '01',
      pchsSttsCd: '02', cfmDt: '20261201090300', pchsDt: '20261201', totItemCnt: 1, taxblAmtB: 7000, taxRtB: 18, taxAmtB: 1067.8, totAmt: 7000,
      itemList: [expect.objectContaining({ itemSeq: 1, itemCd: juice.itemCd, spplrItemCd: 'RW1NTXU0000001', spplrItemNm: 'Synthetic juice', qty: 2, prc: 3500, taxblAmt: 7000, taxAmt: 1067.8, totAmt: 7000 })],
    });
    expect(outbox[0]!.payload).toHaveProperty('wrhsDt', expect.stringMatching(/^\d{14}$/));

    await sendOutbox(setup);
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } })).syncStatus).toBe('SENT');
    const state = (await request(simUrl).get('/__sim/state')).body.find((row: { tin: string }) => row.tin === setup.company.tin);
    expect(state.purchases).toEqual([1]);
    expect(state.stockMaster[juice.itemCd]).toBe(2);

    await request(app).post(`/api/v1/purchases/incoming/${id}/accept`).set(setup.admin.auth).send({}).expect(409);
  });

  it('maps the next invoice of the same supplier automatically', async () => {
    const original = await prisma.rraIncomingPurchase.findFirstOrThrow({ where: { branchId: setup.hq.id } });
    const second = await prisma.rraIncomingPurchase.create({
      data: { companyId: setup.company.id, branchId: setup.hq.id, spplrTin: '999991111', spplrBhfId: '00', spplrInvcNo: 3, spplrNm: 'SYNTHETIC SUPPLIER LTD', totAmt: '7000', payload: { ...(original.payload as object), spplrInvcNo: 3 } },
    });
    const accepted = await request(app).post(`/api/v1/purchases/incoming/${second.id}/accept`).set(setup.admin.auth).send({}).expect(200);
    expect(accepted.body).toMatchObject({ status: 'ACCEPTED', purchaseInvcNo: 2 });
    const balance = await prisma.stockBalance.findFirstOrThrow({ where: { item: { name: 'Our juice', companyId: setup.company.id } } });
    expect(balance.qty.toFixed(3)).toBe('4.000');
  });

  it('books a supplier refund as a return of the original purchase: stock out, rcptTyCd R', async () => {
    const source = await prisma.rraIncomingPurchase.findFirstOrThrow({ where: { branchId: setup.hq.id, spplrInvcNo: 2 } });
    const original = await prisma.purchase.findUniqueOrThrow({ where: { id: source.purchaseId! } });
    const juice = await prisma.item.findFirstOrThrow({ where: { name: 'Our juice', companyId: setup.company.id } });
    const refund = await prisma.rraIncomingPurchase.create({
      data: { companyId: setup.company.id, branchId: setup.hq.id, spplrTin: '999991111', spplrBhfId: '00', spplrInvcNo: 9, spplrNm: 'SYNTHETIC SUPPLIER LTD', totAmt: '7000', payload: { ...(source.payload as object), spplrInvcNo: 9, rcptTyCd: 'R' } },
    });
    const url = `/api/v1/purchases/incoming/${refund.id}`;
    const detail = await request(app).get(url).set(setup.admin.auth).expect(200);
    expect(detail.body).toMatchObject({ isRefund: true, originalCandidates: expect.arrayContaining([expect.objectContaining({ id: original.id })]) });

    const refused = await request(app).post(`${url}/accept`).set(setup.admin.auth).send({}).expect(422);
    expect(refused.body.error.code).toBe('ORIGINAL_PURCHASE_REQUIRED');

    const before = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: juice.id } });
    const accepted = await request(app).post(`${url}/accept`).set(setup.admin.auth).send({ originalPurchaseId: original.id }).expect(200);
    const booked = await prisma.purchase.findUniqueOrThrow({ where: { id: accepted.body.purchaseId } });
    expect(booked).toMatchObject({ receiptTypeCd: 'R', status: 'REFUNDED', originalPurchaseId: original.id, orgInvcNo: original.invcNo, warehousedAt: null });
    const after = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: juice.id } });
    expect(after.qty.toFixed(3)).toBe(before.qty.minus(2).toFixed(3));
    const sent = await prisma.outbox.findFirstOrThrow({ where: { sourceId: booked.id, endpoint: SAVE_PURCHASES_PATH } });
    expect(sent.payload).toMatchObject({ rcptTyCd: 'R', pchsSttsCd: '05', orgInvcNo: original.invcNo, wrhsDt: '', totAmt: 7000 });
    expect(sent.payload).toHaveProperty('rfdDt', expect.stringMatching(/^\d{14}$/));

    // The goods of that purchase are gone: a second refund of them is refused.
    const again = await prisma.rraIncomingPurchase.create({
      data: { companyId: setup.company.id, branchId: setup.hq.id, spplrTin: '999991111', spplrBhfId: '00', spplrInvcNo: 10, spplrNm: 'SYNTHETIC SUPPLIER LTD', totAmt: '7000', payload: { ...(source.payload as object), spplrInvcNo: 10, rcptTyCd: 'R' } },
    });
    const over = await request(app).post(`/api/v1/purchases/incoming/${again.id}/accept`).set(setup.admin.auth).send({ originalPurchaseId: original.id }).expect(422);
    expect(over.body.error.code).toBe('RETURN_EXCEEDS_PURCHASED');
  });

  it('keeps the request date when a row from RRA cannot be read, so it is asked for again', async () => {
    const vsdc = await startFakeVsdc();
    const other = await createCompanyWithDevice(vsdc.url, 'PURCHASE UNREADABLE LTD');
    vsdc.reply('/trnsPurchase/selectTrnsPurchaseSales', () => vsdcOk({ saleList: [{ spplrTin: 'bad' }] }));
    const result = await request(app).post('/api/v1/purchases/incoming/sync').set(other.admin.auth).send({}).expect(200);
    expect(result.body).toMatchObject({ received: 0, unreadable: 1, lastReqDt: '20180101000000' });
    await vsdc.close();
  });

  it('rejects a purchase: CANCELLED, no stock, savePurchases with status 04 and the reason', async () => {
    const other = await companyWithDevice('PURCHASE REJECT LTD');
    await sync(other).expect(200);
    const { body: page } = await list(other, 'NEW');
    const id = page.data[0].id as string;
    await request(app).post(`/api/v1/purchases/incoming/${id}/reject`).set(other.admin.auth).send({ reason: 'x' }).expect(400);
    const rejected = await request(app).post(`/api/v1/purchases/incoming/${id}/reject`).set(other.admin.auth).send({ reason: 'Goods never delivered' }).expect(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', reason: 'Goods never delivered', purchaseInvcNo: 1 });
    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: rejected.body.purchaseId } });
    expect(purchase).toMatchObject({ status: 'CANCELLED', warehousedAt: null });
    expect(await prisma.stockMovement.count({ where: { sourceId: purchase.id } })).toBe(0);
    const row = await prisma.outbox.findFirstOrThrow({ where: { sourceId: purchase.id } });
    expect(row.payload).toMatchObject({ pchsSttsCd: '04', wrhsDt: '', remark: 'Goods never delivered', itemList: [expect.objectContaining({ itemCd: 'RW1NTXU0000001' })] });
    expect(row.payload).toHaveProperty('cnclDt', expect.stringMatching(/^\d{14}$/));
    await request(app).post(`/api/v1/purchases/incoming/${id}/accept`).set(other.admin.auth).send({}).expect(409);

    // Each company sees only its own inbox.
    await request(app).get(`/api/v1/purchases/incoming/${id}`).set(setup.admin.auth).expect(404);
  });

  it('is for buyers: a cashier cannot read or accept; the Auditor reads only', async () => {
    const cashier = await createTestUser({ role: 'Cashier', branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/purchases/incoming').set(cashier.auth).expect(403);
    await request(app).post('/api/v1/purchases/incoming/sync').set(cashier.auth).send({}).expect(403);
    const auditor = await createTestUser({ role: 'Auditor', branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/purchases/incoming').set(auditor.auth).expect(200);
    await request(app).post('/api/v1/purchases/incoming/sync').set(auditor.auth).send({}).expect(403);
  });
});
