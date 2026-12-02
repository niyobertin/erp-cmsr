import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildQrPayload, type ReceiptLabel } from '@cmsr/receipt-renderer';
import { fromVsdcDateTime } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createDraftInvoice } from '../../test/salesFixtures.js';
import { saveFromSaveSales } from './signature.service.js';

const app = createApp();
type Company = Awaited<ReturnType<typeof createTestCompany>>;

async function deviceFor(company: Company) {
  return prisma.device.create({
    data: { branchId: company.hq.id, deviceSerial: `dvc-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: 'http://127.0.0.1:1', initializedAt: new Date() },
  });
}

/** saveSales response like the issue sample, with the given counters. */
function response(rcptNo: number, totRcptNo: number, signed = true) {
  return {
    resultCd: '000',
    resultMsg: 'It is succeeded',
    resultDt: '20260226194328',
    data: {
      rcptNo,
      totRcptNo,
      intrlData: signed ? 'GZGGIZLYTJSSD7YLYLGIIG6FCY' : null,
      rcptSign: signed ? 'TQZMKL57AGBMSTPO' : null,
      vsdcRcptPbctDate: '20211027162114',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    },
  };
}

const invoiceFor = (deviceId: string) =>
  createDraftInvoice({ companyId: company.company.id, branchId: company.hq.id, deviceId, userId: company.admin.user.id });

async function sign(deviceId: string, label: ReceiptLabel, rcptNo: number, totRcptNo: number, signed = true) {
  const invoice = await invoiceFor(deviceId);
  return prisma.$transaction((tx) => saveFromSaveSales(tx, { invoiceId: invoice.id, deviceId, label, response: response(rcptNo, totRcptNo, signed) }));
}

let company: Company;
beforeAll(async () => {
  company = await createTestCompany('RECEIPT COUNTERS LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('receipt counters (CMSR-60)', () => {
  it('10 NS + 2 NR → NS 10, NR 2, total 12, no mismatch', async () => {
    const device = await deviceFor(company);
    let total = 0;
    for (let n = 1; n <= 10; n += 1) expect((await sign(device.id, 'NS', n, ++total)).mismatches).toEqual([]);
    for (let n = 1; n <= 2; n += 1) expect((await sign(device.id, 'NR', n, ++total)).mismatches).toEqual([]);

    const counters = await request(app).get(`/api/v1/receipts/counters?deviceId=${device.id}`).set(company.admin.auth).expect(200);
    expect(counters.body.total).toBe(12);
    expect(Object.fromEntries(counters.body.labels.map((row: { label: string; lastNo: number }) => [row.label, row.lastNo]))).toEqual({
      NS: 10,
      NR: 2,
      CS: 0,
      CR: 0,
      TS: 0,
      TR: 0,
      PS: 0,
    });
    expect(counters.body.lastMismatch).toBeNull();
  });

  it('keeps the VSDC numbers on a mismatch, logs it and audits COUNTER_MISMATCH', async () => {
    const device = await deviceFor(company);
    await sign(device.id, 'NS', 1, 1);
    const { mismatches, signature } = await sign(device.id, 'NS', 5, 9);
    expect(mismatches).toEqual([
      { counter: 'label', expected: 2, received: 5 },
      { counter: 'total', expected: 2, received: 9 },
    ]);
    expect(signature).toMatchObject({ rcptNo: 5, totRcptNo: 9 });
    const counter = await prisma.receiptCounter.findUniqueOrThrow({ where: { deviceId_label: { deviceId: device.id, label: 'NS' } } });
    expect(counter.lastNo).toBe(5);
    expect(counter.mismatchNote).toBe('NS expected 2, VSDC sent 5; total expected 2, VSDC sent 9');
    expect((await prisma.device.findUniqueOrThrow({ where: { id: device.id } })).lastSaleRcptNo).toBe(9);
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'ReceiptCounter', entityId: `${device.id}:NS` } });
    expect(audit?.reason).toMatch(/^COUNTER_MISMATCH/);

    // The next receipt continues from the VSDC numbers.
    expect((await sign(device.id, 'NS', 6, 10)).mismatches).toEqual([]);
    const counters = await request(app).get(`/api/v1/receipts/counters?deviceId=${device.id}`).set(company.admin.auth).expect(200);
    expect(counters.body.lastMismatch).toMatchObject({ label: 'NS', note: expect.stringContaining('VSDC sent 5') });
  });

  it('runs two tills on the same device in order (counter rows locked)', async () => {
    const device = await deviceFor(company);
    await Promise.all([sign(device.id, 'NS', 1, 1), sign(device.id, 'NR', 1, 2)]);
    const reloaded = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect([1, 2]).toContain(reloaded.lastSaleRcptNo);
    expect(await prisma.invoiceSignature.count({ where: { deviceId: device.id } })).toBe(2);
  });
});

describe('signature storage', () => {
  it('stores the response with the QR built by buildQrPayload and the raw answer', async () => {
    const device = await deviceFor(company);
    const { signature } = await sign(device.id, 'NS', 27, 32);
    expect(signature).toMatchObject({
      label: 'NS',
      rcptNo: 27,
      totRcptNo: 32,
      internalData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      receiptSign: 'TQZMKL57AGBMSTPO',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
    expect(signature.vsdcIssuedAt.toISOString()).toBe('2021-10-27T14:21:14.000Z');
    expect(signature.qrPayload).toBe(
      buildQrPayload({
        vsdcIssuedAt: fromVsdcDateTime('20211027162114')!,
        sdcId: 'SDC010000005',
        rcptNo: 27,
        totRcptNo: 32,
        label: 'NS',
        internalData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
        receiptSignature: 'TQZMKL57AGBMSTPO',
      }),
    );
    expect(signature.qrPayload).toBe('27102021#162114#SDC010000005#27/32 NS#GZGGIZLYTJSSD7YLYLGIIG6FCY#TQZMKL57AGBMSTPO');
    expect(signature.rawResponse).toEqual(response(27, 32));
  });

  it('stores training and proforma answers without signature or QR', async () => {
    const device = await deviceFor(company);
    const { signature } = await sign(device.id, 'TS', 1, 1, false);
    expect(signature).toMatchObject({ internalData: null, receiptSign: null, qrPayload: null });
  });

  it('refuses answers that are not a signature', async () => {
    const device = await deviceFor(company);
    await expect(
      invoiceFor(device.id).then((invoice) => prisma.$transaction((tx) => saveFromSaveSales(tx, { invoiceId: invoice.id, deviceId: device.id, label: 'NS', response: { resultCd: '882', data: null } }))),
    ).rejects.toMatchObject({ code: 'VSDC_RESPONSE_INVALID' });
    await expect(sign(device.id, 'NS', 1, 1, false)).rejects.toMatchObject({ code: 'VSDC_RESPONSE_INVALID' });
    const bad = response(1, 1);
    bad.data.vsdcRcptPbctDate = '2021-10-27';
    await expect(
      invoiceFor(device.id).then((invoice) => prisma.$transaction((tx) => saveFromSaveSales(tx, { invoiceId: invoice.id, deviceId: device.id, label: 'NS', response: bad }))),
    ).rejects.toMatchObject({ code: 'VSDC_RESPONSE_INVALID' });
    // Nothing moved.
    expect(await prisma.receiptCounter.count({ where: { deviceId: device.id } })).toBe(0);
  });

  it('rejects UPDATE and DELETE on InvoiceSignature at database level', async () => {
    const device = await deviceFor(company);
    const { signature } = await sign(device.id, 'NS', 1, 1);
    await expect(prisma.$executeRaw`UPDATE "InvoiceSignature" SET "rcptNo" = 99 WHERE "invoiceId" = ${signature.invoiceId}::uuid`).rejects.toThrow(/insert-only/);
    await expect(prisma.$executeRaw`DELETE FROM "InvoiceSignature" WHERE "invoiceId" = ${signature.invoiceId}::uuid`).rejects.toThrow(/insert-only/);
    expect((await prisma.invoiceSignature.findUniqueOrThrow({ where: { invoiceId: signature.invoiceId } })).rcptNo).toBe(1);
  });
});

describe('GET /receipts/counters', () => {
  it('needs reports.xz / settings.manage / audit.view and hides other companies', async () => {
    const device = await deviceFor(company);
    const cashier = await createTestUser({ companyId: company.company.id, roleId: company.roles.Cashier, branchIds: [company.hq.id] });
    await request(app).get(`/api/v1/receipts/counters?deviceId=${device.id}`).set(cashier.auth).expect(200);
    const stockKeeper = await createTestUser({ companyId: company.company.id, roleId: company.roles.StockKeeper, branchIds: [company.hq.id] });
    await request(app).get(`/api/v1/receipts/counters?deviceId=${device.id}`).set(stockKeeper.auth).expect(403);
    const stranger = await createTestCompany('OTHER COUNTERS LTD');
    await request(app).get(`/api/v1/receipts/counters?deviceId=${device.id}`).set(stranger.admin.auth).expect(404);
    await request(app).get('/api/v1/receipts/counters?deviceId=nope').set(company.admin.auth).expect(400);
  });
});
