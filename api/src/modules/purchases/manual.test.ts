import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnSent } from '../../lib/outbox/outbox.processor.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { PURCHASE_SOURCE_TYPE, SAVE_PURCHASES_PATH, markPurchaseSent } from './purchases.onSent.js';

const app = createApp();
let server: Server;
let simUrl: string;
let setup: Awaited<ReturnType<typeof createTestCompany>> & { deviceId: string };
let supplierId: string;

const post = (path: string, body: unknown, auth = setup.admin.auth, key = randomUUID()) =>
  request(app).post(`/api/v1/purchases${path}`).set(auth).set('Idempotency-Key', key).send(body as object);

beforeAll(async () => {
  await seedSaleCodeLists();
  registerOnSent(PURCHASE_SOURCE_TYPE, markPurchaseSent);
  server = createVsdcMockApp().listen(0);
  simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const company = await createTestCompany('MANUAL PURCHASE LTD');
  const device = await prisma.device.create({ data: { branchId: company.hq.id, deviceSerial: `man-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(company.admin.auth).send({}).expect(200);
  setup = { ...company, deviceId: device.id };
  supplierId = (await prisma.supplier.create({ data: { companyId: company.company.id, name: 'Local farm (no EBM)' } })).id;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('manual purchases (CMSR-63, T23)', () => {
  let purchaseId: string;
  let maize: { id: string; itemCd: string };
  let rice: { id: string; itemCd: string };

  it('records a purchase: taxes from the tax engine, savePurchases (M) first, stock in at cost excl. VAT, sent to the VSDC', async () => {
    maize = await createSaleItem(setup.company.id, { name: 'Maize flour', taxTyCd: 'B' });
    rice = await createSaleItem(setup.company.id, { name: 'Rice', taxTyCd: 'A' });
    const key = randomUUID();
    const body = {
      supplierId,
      purchaseDate: toKigaliIsoDate(),
      paymentTypeCd: '02',
      supplierInvoiceNo: 77,
      lines: [
        { itemId: maize.id, qty: 10, unitPrice: 1180 },
        { itemId: rice.id, qty: 4, unitPrice: 900, discountRate: 10 },
      ],
    };
    const created = await post('', body, setup.admin.auth, key).expect(201);
    purchaseId = created.body.id;
    expect(created.body).toMatchObject({ invcNo: 1, receiptTypeCd: 'P', registrationType: 'M', status: 'APPROVED', supplierName: 'Local farm (no EBM)', totalAmount: '15040.00', totTaxAmt: '1800.00' });
    expect(created.body.lines).toEqual([
      expect.objectContaining({ itemSeq: 1, qty: '10.000', taxableAmt: '11800.00', taxAmt: '1800.00', returnableQty: '10.000' }),
      expect.objectContaining({ itemSeq: 2, qty: '4.000', taxableAmt: '3240.00', taxAmt: '0.00', discountRate: '10.00' }),
    ]);

    // Same key and body: the stored answer, nothing booked twice.
    const replay = await post('', body, setup.admin.auth, key).expect(201);
    expect(replay.body.id).toBe(purchaseId);
    expect(await prisma.purchase.count({ where: { companyId: setup.company.id } })).toBe(1);

    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: maize.id } })).avgCost.toFixed(2)).toBe('1000.00');
    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: rice.id } })).avgCost.toFixed(2)).toBe('810.00');

    const outbox = await prisma.outbox.findMany({ where: { deviceId: setup.deviceId, endpoint: { in: [SAVE_PURCHASES_PATH, '/stock/saveStockItems', '/stockMaster/saveStockMaster'] } }, orderBy: { id: 'asc' } });
    expect(outbox.map((row) => row.endpoint)).toEqual([SAVE_PURCHASES_PATH, '/stock/saveStockItems', '/stockMaster/saveStockMaster', '/stockMaster/saveStockMaster']);
    expect(outbox[0]!.payload).toMatchObject({
      invcNo: 1, orgInvcNo: 0, spplrTin: null, spplrNm: 'Local farm (no EBM)', spplrInvcNo: 77, regTyCd: 'M', pchsTyCd: 'N', rcptTyCd: 'P', pmtTyCd: '02', pchsSttsCd: '02',
      totItemCnt: 2, taxblAmtA: 3240, taxblAmtB: 11800, taxRtB: 18, taxAmtB: 1800, totTaxblAmt: 15040, totTaxAmt: 1800, totAmt: 15040,
      itemList: [
        expect.objectContaining({ itemSeq: 1, itemCd: maize.itemCd, qty: 10, prc: 1180, splyAmt: 11800, taxblAmt: 11800, taxAmt: 1800, taxTyCd: 'B' }),
        expect.objectContaining({ itemSeq: 2, itemCd: rice.itemCd, qty: 4, prc: 900, splyAmt: 3600, dcRt: 10, dcAmt: 360, taxblAmt: 3240, taxAmt: 0, taxTyCd: 'A' }),
      ],
    });

    await processDeviceOutbox(setup.deviceId, createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined }));
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } })).syncStatus).toBe('SENT');
    const state = (await request(simUrl).get('/__sim/state')).body.find((row: { tin: string }) => row.tin === setup.company.tin);
    expect(state.purchases).toEqual([1]);
    expect(state.stockMaster[maize.itemCd]).toBe(10);
  });

  it('refuses an unknown supplier, a future date and an empty purchase', async () => {
    await post('', { supplierId: randomUUID(), purchaseDate: toKigaliIsoDate(), paymentTypeCd: '01', lines: [{ itemId: maize.id, qty: 1, unitPrice: 1 }] }).expect(404);
    const future = await post('', { supplierId, purchaseDate: addDaysIso(toKigaliIsoDate(), 2), paymentTypeCd: '01', lines: [{ itemId: maize.id, qty: 1, unitPrice: 1 }] }).expect(422);
    expect(future.body.error.code).toBe('PURCHASE_DATE_FUTURE');
    await post('', { supplierId, purchaseDate: toKigaliIsoDate(), paymentTypeCd: '01', lines: [] }).expect(400);
  });

  it('returns part of a purchase: R document with its own number, savePurchases 05, stock out 12; never beyond what was bought', async () => {
    const ret = await post(`/${purchaseId}/return`, { reason: 'Damaged bags', lines: [{ itemSeq: 1, qty: 3 }] }).expect(201);
    expect(ret.body).toMatchObject({ receiptTypeCd: 'R', status: 'REFUNDED', invcNo: 2, orgInvcNo: 1, originalPurchaseId: purchaseId, totalAmount: '3540.00', totTaxAmt: '540.00', remark: 'Damaged bags' });
    const row = await prisma.outbox.findFirstOrThrow({ where: { sourceId: ret.body.id, endpoint: SAVE_PURCHASES_PATH } });
    expect(row.payload).toMatchObject({ invcNo: 2, orgInvcNo: 1, rcptTyCd: 'R', pchsSttsCd: '05', wrhsDt: '', totAmt: 3540, itemList: [expect.objectContaining({ itemSeq: 1, qty: 3, taxblAmt: 3540, taxAmt: 540 })] });
    expect(row.payload).toHaveProperty('rfdDt', expect.stringMatching(/^\d{14}$/));
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { sourceId: ret.body.id }, include: { lines: true } });
    expect(movement.sarTyCd).toBe('12');
    expect(movement.lines[0]!.unitCost.toFixed(2)).toBe('1000.00');
    expect((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: maize.id } })).qty.toFixed(3)).toBe('7.000');

    const detail = await request(app).get(`/api/v1/purchases/${purchaseId}`).set(setup.admin.auth).expect(200);
    expect(detail.body.lines[0].returnableQty).toBe('7.000');

    const tooMuch = await post(`/${purchaseId}/return`, { reason: 'More damage', lines: [{ itemSeq: 1, qty: 8 }] }).expect(422);
    expect(tooMuch.body.error).toMatchObject({ code: 'RETURN_EXCEEDS_PURCHASED', details: { available: '7.000' } });
    await post(`/${ret.body.id}/return`, { reason: 'Return of a return', lines: [{ itemSeq: 1, qty: 1 }] }).expect(422);
  });

  it('serialises concurrent returns, and cannot return goods no longer in stock', async () => {
    const results = await Promise.all([
      post(`/${purchaseId}/return`, { reason: 'Race one', lines: [{ itemSeq: 2, qty: 4 }] }),
      post(`/${purchaseId}/return`, { reason: 'Race two', lines: [{ itemSeq: 2, qty: 4 }] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);

    // 7 maize left in stock but sold down to 2: returning 5 would take stock below zero.
    await prisma.$transaction(async (tx) => {
      const { post: postStock } = await import('../stock/stockLedger.service.js');
      const warehouse = await tx.warehouse.findFirstOrThrow({ where: { branchId: setup.hq.id } });
      await postStock(tx, { branchId: setup.hq.id, deviceId: setup.deviceId, warehouseId: warehouse.id, sarTyCd: '11', registrationType: 'M', occurredAt: new Date(), sourceType: 'ADJUSTMENT', userId: setup.admin.user.id, lines: [{ itemId: maize.id, qty: '5', unitPrice: '1180' }] });
    });
    const short = await post(`/${purchaseId}/return`, { reason: 'Too late', lines: [{ itemSeq: 1, qty: 5 }] }).expect(422);
    expect(short.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('lists purchases and returns; buyers record them, the Auditor only reads', async () => {
    const all = await request(app).get('/api/v1/purchases').set(setup.admin.auth).expect(200);
    expect(all.body.data.map((row: { receiptTypeCd: string }) => row.receiptTypeCd).sort()).toEqual(['P', 'R', 'R']);
    const returns = await request(app).get('/api/v1/purchases?kind=return').set(setup.admin.auth).expect(200);
    expect(returns.body.total).toBe(2);
    const cashier = await createTestUser({ role: 'Cashier', branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/purchases').set(cashier.auth).expect(403);
    const auditor = await createTestUser({ role: 'Auditor', branchIds: [setup.hq.id] });
    await request(app).get(`/api/v1/purchases/${purchaseId}`).set(auditor.auth).expect(200);
    await post(`/${purchaseId}/return`, { reason: 'Auditor try', lines: [{ itemSeq: 1, qty: 1 }] }, auditor.auth).expect(403);
  });
});
