import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createVsdcMockApp } from '../../vsdc-mock/app.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { openPurchases, supplierBalance } from '../purchases/ap.service.js';

const app = createApp();
let server: Server;
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let item: { id: string };
let purchasing: Awaited<ReturnType<typeof createTestUser>>;

const supplier = (name = 'Statement Supplier') => prisma.supplier.create({ data: { companyId: setup.company.id, name, paymentTermDays: 30 } });
const purchase = (supplierId: string, qty: number, paymentTypeCd = '02') =>
  request(app)
    .post('/api/v1/purchases')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ supplierId, purchaseDate: toKigaliIsoDate(), paymentTypeCd, lines: [{ itemId: item.id, qty, unitPrice: 1000 }] });
const returnOf = (purchaseId: string, qty: number) =>
  request(app).post(`/api/v1/purchases/${purchaseId}/return`).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ reason: 'Damaged bags', lines: [{ itemSeq: 1, qty }] });
const pay = (supplierId: string, amount: string, allocations: { documentId: string; amount: string }[] = [], auth = setup.admin.auth) =>
  request(app).post('/api/v1/payments').set(auth).set('Idempotency-Key', randomUUID()).send({ partyType: 'SUPPLIER', partyId: supplierId, methodCd: '06', amount, allocations });
const statement = (supplierId: string, auth = setup.admin.auth, query = '') => request(app).get(`/api/v1/suppliers/${supplierId}/statement${query}`).set(auth);
const rows = (lines: { kind: string; reference: string; purchased: string; reduced: string; balance: string }[]) => lines.map((l) => [l.kind, l.purchased, l.reduced, l.balance]);

beforeAll(async () => {
  await seedSaleCodeLists();
  server = createVsdcMockApp().listen(0);
  const simUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setup = await createTestCompany('SUPPLIER STATEMENT LTD');
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `sup-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: simUrl } });
  await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(setup.admin.auth).send({}).expect(200);
  item = await createSaleItem(setup.company.id, { name: 'Maize flour', taxTyCd: 'A' });
  purchasing = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
});
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('supplier statement (CMSR-42)', () => {
  it('lists credit purchases, returns and payments with a running balance equal to the AP balance', async () => {
    const sup = await supplier();
    const cash = await purchase(sup.id, 1, '01').expect(201); // paid at once: never on the statement
    const a = (await purchase(sup.id, 10).expect(201)).body; // 10 000 on credit
    const b = (await purchase(sup.id, 5).expect(201)).body; // 5 000 on credit
    const ret = (await returnOf(a.id, 3).expect(201)).body; // 3 000 back
    const paid = (await pay(sup.id, '4000', [{ documentId: a.id, amount: '4000' }]).expect(201)).body;

    const res = await statement(sup.id).expect(200);
    expect(rows(res.body.lines)).toEqual([
      ['PURCHASE', '10000.00', '0.00', '10000.00'],
      ['PURCHASE', '5000.00', '0.00', '15000.00'],
      ['RETURN', '0.00', '3000.00', '12000.00'],
      ['PAYMENT', '0.00', '4000.00', '8000.00'],
    ]);
    expect(res.body.lines.map((l: { reference: string }) => l.reference)).toEqual([`PO ${a.invcNo}`, `PO ${b.invcNo}`, `PR ${ret.invcNo}`, `PAY ${paid.paymentNo}`]);
    expect(res.body.lines.some((l: { documentId: string }) => l.documentId === cash.body.id)).toBe(false);
    expect(res.body).toMatchObject({ openingBalance: '0.00', totalPurchased: '15000.00', totalReduced: '7000.00', closingBalance: '8000.00', supplier: { name: 'Statement Supplier', paymentTermDays: 30 } });

    // The returned goods reduced the open balance of the original purchase, and the AP service agrees with the statement.
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: a.id } })).openBalance.toFixed(2)).toBe('3000.00');
    const ap = await supplierBalance(sup.id, { companyId: setup.company.id });
    expect(ap.balance.toFixed(2)).toBe(res.body.closingBalance);
    expect((await openPurchases(sup.id, { companyId: setup.company.id })).map((p) => [p.purchaseNo, p.openBalance])).toEqual([[String(a.invcNo), '3000.00'], [String(b.invcNo), '5000.00']]);
    const balance = await request(app).get(`/api/v1/suppliers/${sup.id}/balance`).set(setup.admin.auth).expect(200);
    expect(balance.body).toEqual({ supplierId: sup.id, owed: '8000.00', advance: '0.00', balance: '8000.00' });
  });

  it('shows an advance (unallocated payment) as a negative balance: closing = Σ open balances − advances', async () => {
    const sup = await supplier('Advance Supplier');
    const a = (await purchase(sup.id, 4).expect(201)).body;
    await pay(sup.id, '10000', [{ documentId: a.id, amount: '4000' }]).expect(201); // 4 000 settle it, 6 000 advance
    const res = await statement(sup.id).expect(200);
    expect(rows(res.body.lines)).toEqual([
      ['PURCHASE', '4000.00', '0.00', '4000.00'],
      ['PAYMENT', '0.00', '10000.00', '-6000.00'],
    ]);
    expect(res.body.closingBalance).toBe('-6000.00');
    const balance = await request(app).get(`/api/v1/suppliers/${sup.id}/balance`).set(setup.admin.auth).expect(200);
    expect(balance.body).toEqual({ supplierId: sup.id, owed: '0.00', advance: '6000.00', balance: '-6000.00' });
  });

  it('a return only cancels what is still owed after payments', async () => {
    const sup = await supplier('Return After Payment');
    const a = (await purchase(sup.id, 10).expect(201)).body; // 10 000
    await pay(sup.id, '9000', [{ documentId: a.id, amount: '9000' }]).expect(201); // 1 000 still owed
    await returnOf(a.id, 4).expect(201); // 4 000 of goods back, only 1 000 owed
    const res = await statement(sup.id).expect(200);
    expect(rows(res.body.lines)).toEqual([
      ['PURCHASE', '10000.00', '0.00', '10000.00'],
      ['PAYMENT', '0.00', '9000.00', '1000.00'],
      ['RETURN', '0.00', '1000.00', '0.00'],
    ]);
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: a.id } })).openBalance.toFixed(2)).toBe('0.00');
    expect(res.body.closingBalance).toBe('0.00');
  });

  it('carries the balance into a period (opening balance) and rejects a reversed range', async () => {
    const sup = await supplier('Period Supplier');
    await purchase(sup.id, 2).expect(201);
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const later = await statement(sup.id, setup.admin.auth, `?from=${future}&to=${future}`).expect(200);
    expect(later.body).toMatchObject({ openingBalance: '2000.00', lines: [], closingBalance: '2000.00' });
    const reversed = await statement(sup.id, setup.admin.auth, `?from=${future}&to=${toKigaliIsoDate()}`).expect(400);
    expect(reversed.body.error.code).toBe('STATEMENT_RANGE_INVALID');
  });

  it('only counts the documents of the caller\'s branches', async () => {
    const sup = await supplier('Branch Supplier');
    await purchase(sup.id, 3).expect(201);
    const other = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '01', name: 'Other branch' } });
    await prisma.purchase.create({ data: { companyId: setup.company.id, branchId: other.id, purchaseNo: String(Math.floor(Math.random() * 1e9)), supplierName: sup.name, totalAmount: '7000.00', openBalance: '7000.00', purchasedAt: new Date(), supplierId: sup.id, paymentTypeCd: '02' } });
    // An Admin assigned to both branches sees both; a user of the head office only sees its own purchases.
    const both = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id, other.id] });
    expect((await statement(sup.id, both.auth).expect(200)).body.closingBalance).toBe('10000.00');
    expect((await statement(sup.id, purchasing.auth).expect(200)).body.closingBalance).toBe('3000.00');
    const mine = await request(app).get(`/api/v1/suppliers/${sup.id}/balance`).set(purchasing.auth).expect(200);
    expect(mine.body.balance).toBe('3000.00');
  });

  it('exports to PDF (audited) and keeps other companies and unauthorised roles out', async () => {
    const sup = await supplier('Pdf Supplier');
    await purchase(sup.id, 2).expect(201);
    const pdf = await request(app).get(`/api/v1/suppliers/${sup.id}/statement.pdf`).set(setup.admin.auth).buffer().parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await prisma.auditLog.count({ where: { action: 'EXPORT', entity: 'Supplier', entityId: sup.id } })).toBe(1);

    const stranger = await createTestCompany('OTHER SUPPLIER CO');
    expect((await statement(sup.id, stranger.admin.auth).expect(404)).body.error.code).toBe('SUPPLIER_NOT_FOUND');
    await request(app).get(`/api/v1/suppliers/${sup.id}/balance`).set(stranger.admin.auth).expect(404);
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await statement(sup.id, auditor.auth).expect(200);
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await statement(sup.id, cashier.auth).expect(403);
  });
});
