import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnSent } from '../../lib/outbox/outbox.processor.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { PURCHASE_SOURCE_TYPE, markPurchaseSent } from './purchases.onSent.js';

/** RRA's supplier invoice numbers have ten digits (2440932811): they must not be squeezed into a 32-bit column. */
const BIG = 2_440_932_811;
const app = createApp();
let server: Server;
let setup: Awaited<ReturnType<typeof createTestCompany>> & { deviceId: string };
let supplierId: string;

beforeAll(async () => {
  await seedSaleCodeLists();
  registerOnSent(PURCHASE_SOURCE_TYPE, markPurchaseSent);
  server = createVsdcMockApp().listen(0);
  const simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const company = await createTestCompany('BIG INVOICE LTD');
  const device = await prisma.device.create({ data: { branchId: company.hq.id, deviceSerial: `big-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(company.admin.auth).send({}).expect(200);
  setup = { ...company, deviceId: device.id };
  supplierId = (await prisma.supplier.create({ data: { companyId: company.company.id, name: 'TESTING COMPANY 14 LTD' } })).id;
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('supplier invoice numbers beyond 2^31 (RRA purchases)', () => {
  it('a manual purchase keeps a ten-digit supplier invoice number, returns it, finds it by search and sends it to the VSDC', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Regular', taxTyCd: 'A' });
    const created = await request(app)
      .post('/api/v1/purchases')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ supplierId, purchaseDate: toKigaliIsoDate(), paymentTypeCd: '01', supplierInvoiceNo: BIG, lines: [{ itemId: item.id, qty: 1, unitPrice: 9000 }] })
      .expect(201);
    expect(created.body.spplrInvcNo).toBe(BIG);
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: created.body.id } })).spplrInvcNo).toBe(BigInt(BIG));

    const found = await request(app).get(`/api/v1/purchases?q=${BIG}`).set(setup.admin.auth).expect(200);
    expect(found.body.data.map((row: { id: string }) => row.id)).toContain(created.body.id);
    // A number this large is no receipt number of ours, and searching for it must not break.
    expect((await request(app).get('/api/v1/purchases?q=99999999999999').set(setup.admin.auth).expect(200)).body.total).toBe(0);

    const queued = await prisma.outbox.findFirstOrThrow({ where: { sourceId: created.body.id } });
    expect((queued.payload as { spplrInvcNo: number }).spplrInvcNo).toBe(BIG);
    await processDeviceOutbox(setup.deviceId, createPrismaOutboxDeps(prisma, { timeoutMs: 5_000, notifyDead: async () => undefined }));

    // A return copies the supplier's number onto its own record.
    const back = await request(app)
      .post(`/api/v1/purchases/${created.body.id}/return`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ reason: 'Damaged goods returned', lines: [{ itemSeq: 1, qty: 1 }] })
      .expect(201);
    expect(back.body.spplrInvcNo).toBe(BIG);
  });

  it('RRA incoming purchases store and show the same ten-digit number, and a duplicate is still ignored', async () => {
    const insert = () => prisma.$executeRaw`
      INSERT INTO "RraIncomingPurchase" ("companyId", "branchId", "spplrTin", "spplrBhfId", "spplrInvcNo", "spplrNm", "salesDate", "totAmt", "payload")
      VALUES (${setup.company.id}::uuid, ${setup.hq.id}::uuid, ${'999909695'}, ${'00'}, ${BIG}, ${'TESTING COMPANY 14 LTD'}, ${'20240930'}, ${'9000.00'}::numeric, ${'{}'}::jsonb)
      ON CONFLICT ("branchId", "spplrTin", "spplrBhfId", "spplrInvcNo") DO NOTHING`;
    expect(await insert()).toBe(1);
    expect(await insert()).toBe(0);
    const rows = await request(app).get('/api/v1/purchases/incoming?status=NEW').set(setup.admin.auth).expect(200);
    expect(rows.body.data.find((row: { spplrTin: string }) => row.spplrTin === '999909695').spplrInvcNo).toBe(BIG);
  });
});
