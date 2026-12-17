import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.default.js';
import { invalidateOverview } from './overview.service.js';

/** CMSR-79: the overview answers in under 2 s with 100 000 invoices in the branch. */
const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
const N = 100_000;

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'PERF LTD');
  const item = await createSaleItem(setup.company.id, { name: 'Perf item', defaultPrice: '1180', taxTyCd: 'B', costPrice: '600' });
  const warehouseId = (await prisma.$transaction((tx) => ensureDefaultWarehouse(tx, setup.hq))).id;
  // 100 000 signed sales spread over 100 days (1 000 a day, today included), each with a line and a payment.
  await prisma.$executeRaw`
    INSERT INTO "SalesInvoice" ("id","companyId","branchId","deviceId","warehouseId","invcNo","salesType","receiptType","status","salesDate","confirmedAt","totItemCnt",
      "taxblAmtA","taxblAmtB","taxblAmtC","taxblAmtD","taxRtA","taxRtB","taxRtC","taxRtD","taxAmtA","taxAmtB","taxAmtC","taxAmtD","totTaxblAmt","totTaxAmt","totAmt","issuedById")
    SELECT gen_random_uuid(), ${setup.company.id}::uuid, ${setup.hq.id}::uuid, ${setup.device.id}::uuid, ${warehouseId}::uuid, g, 'NORMAL', 'SALE', 'APPROVED',
           (${toKigaliIsoDate(new Date())}::date - (g % 100)::int), now() - ((g % 100)::int * interval '1 day') - ((g % 600)::int * interval '1 minute'), 1,
           0, 1180, 0, 0, 0, 18, 0, 0, 0, 180, 0, 0, 1180, 180, 1180, ${setup.admin.user.id}::uuid
    FROM generate_series(1, ${N}::int) AS g`;
  await prisma.$executeRaw`
    INSERT INTO "SalesInvoiceLine" ("id","invoiceId","itemSeq","itemId","itemCd","itemClsCd","itemName","pkgUnitCd","pkg","qtyUnitCd","qty","unitPrice","supplyAmt","taxTyCd","taxableAmt","taxAmt","totalAmt","costAmt")
    SELECT gen_random_uuid(), s."id", 1, ${item.id}::uuid, ${item.itemCd}, ${item.itemClsCd}, 'Perf item', 'NT', 1, 'U', 1, 1180, 1180, 'B', 1180, 180, 1180, 600
    FROM "SalesInvoice" s WHERE s."branchId" = ${setup.hq.id}::uuid`;
  await prisma.$executeRaw`
    INSERT INTO "InvoicePayment" ("id","invoiceId","methodCd","amount") SELECT gen_random_uuid(), s."id", CASE WHEN (s."invcNo" / 100) % 2 = 0 THEN '01' ELSE '06' END, 1180 FROM "SalesInvoice" s WHERE s."branchId" = ${setup.hq.id}::uuid`;
  await prisma.$executeRaw`ANALYZE "SalesInvoice"`;
  await prisma.$executeRaw`ANALYZE "SalesInvoiceLine"`;
}, 300_000);
afterAll(async () => {
  // Do not leave 100 000 invoices behind in the shared test database (the lock triggers are switched off, inside one transaction, for this clean-up only).
  await prisma
    .$transaction([
      prisma.$executeRawUnsafe('ALTER TABLE "SalesInvoice" DISABLE TRIGGER USER'),
      prisma.$executeRawUnsafe('ALTER TABLE "SalesInvoiceLine" DISABLE TRIGGER USER'),
      prisma.$executeRawUnsafe('ALTER TABLE "InvoicePayment" DISABLE TRIGGER USER'),
      prisma.$executeRaw`DELETE FROM "InvoicePayment" WHERE "invoiceId" IN (SELECT id FROM "SalesInvoice" WHERE "branchId" = ${setup.hq.id}::uuid)`,
      prisma.$executeRaw`DELETE FROM "SalesInvoiceLine" WHERE "invoiceId" IN (SELECT id FROM "SalesInvoice" WHERE "branchId" = ${setup.hq.id}::uuid)`,
      prisma.$executeRaw`DELETE FROM "SalesInvoice" WHERE "branchId" = ${setup.hq.id}::uuid`,
      prisma.$executeRawUnsafe('ALTER TABLE "SalesInvoice" ENABLE TRIGGER USER'),
      prisma.$executeRawUnsafe('ALTER TABLE "SalesInvoiceLine" ENABLE TRIGGER USER'),
      prisma.$executeRawUnsafe('ALTER TABLE "InvoicePayment" ENABLE TRIGGER USER'),
    ])
    .catch((error: unknown) => console.warn('perf clean-up failed', String(error).slice(0, 400)));
  await vsdc.close();
  await prisma.$disconnect();
}, 180_000);

describe('management overview speed (CMSR-79)', () => {
  it('answers in under 2 seconds with 100 000 invoices, and the figures are right', async () => {
    await invalidateOverview(setup.hq.id);
    const started = Date.now();
    const res = await request(app).get('/api/v1/dashboard/overview').set(setup.admin.auth).expect(200);
    const elapsed = Date.now() - started;
    console.log(`overview over ${N} invoices: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(2000);
    // 1 000 sales a day of 1 180: g % 100 = 0 → 1 000 invoices today.
    expect(res.body.receipts.NS).toBe(1000);
    expect(res.body.sales.today).toBe('1180000.00');
    expect(res.body.margin.margin).toBe('400000.00');
    expect(res.body.topItems[0]).toMatchObject({ name: 'Perf item', qty: '1000.000', amount: '1180000.00' });
    expect(res.body.paymentsByMethod.map((p: { methodCd: string }) => p.methodCd)).toEqual(['01', '06']);
    const cachedStarted = Date.now();
    await request(app).get('/api/v1/dashboard/overview').set(setup.admin.auth).expect(200);
    expect(Date.now() - cachedStarted).toBeLessThan(500);
    expect(toKigaliIsoDate(new Date())).toBe(res.body.date);
  });
});
