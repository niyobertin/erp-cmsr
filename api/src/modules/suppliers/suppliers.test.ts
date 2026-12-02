import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { SELECT_CUSTOMER_PATH } from '../customers/taxpayers.service.js';
import * as itemMaps from './itemMap.service.js';
import { findOrCreateByTin } from './suppliers.service.js';

const app = createApp();
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let company: Company;
let buyer: Awaited<ReturnType<typeof createTestUser>>;
let itemCounter = 0;

async function createItem(companyId: string, name = 'Mapped item') {
  itemCounter += 1;
  return prisma.item.create({
    data: {
      companyId,
      itemCd: `RW2NTU${String(itemCounter).padStart(7, '0')}`,
      itemClsCd: '5059690800',
      itemTyCd: 'FINISHED_PRODUCT',
      name,
      originCountry: 'RW',
      pkgUnitCd: 'NT',
      qtyUnitCd: 'U',
      taxTyCd: 'B',
      defaultPrice: '1000',
    },
  });
}

type Supplier = { id: string; tin: string | null; name: string; active: boolean; itemMapCount: number };

beforeAll(async () => {
  company = await createTestCompany('SUPPLIER TEST LTD');
  buyer = await createTestUser({ companyId: company.company.id, roleId: company.roles.StockKeeper, branchIds: [company.hq.id] });
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('suppliers CRUD (CMSR-41)', () => {
  it('creates, lists, updates and deactivates a supplier, audited', async () => {
    const created = await request(app)
      .post('/api/v1/suppliers')
      .set(buyer.auth)
      .send({ tin: '100600570', name: 'SAMPLE TAXPAYER LTD', phone: '0788123456', paymentTermDays: 30 })
      .expect(201);
    const supplier = created.body as Supplier;
    expect(supplier).toMatchObject({ tin: '100600570', name: 'SAMPLE TAXPAYER LTD', paymentTermDays: 30, active: true, itemMapCount: 0 });

    const list = await request(app).get('/api/v1/suppliers?q=sample').set(buyer.auth).expect(200);
    expect(list.body).toMatchObject({ total: 1, data: [{ id: supplier.id }] });
    expect((await request(app).get('/api/v1/suppliers?q=1006').set(buyer.auth).expect(200)).body.total).toBe(1);

    const updated = await request(app)
      .put(`/api/v1/suppliers/${supplier.id}`)
      .set(buyer.auth)
      .send({ tin: '100600570', name: 'SAMPLE TAXPAYER LTD', email: 'sales@example.rw', paymentTermDays: 15 })
      .expect(200);
    expect(updated.body).toMatchObject({ email: 'sales@example.rw', paymentTermDays: 15, phone: null });

    const off = await request(app).patch(`/api/v1/suppliers/${supplier.id}/active`).set(buyer.auth).send({ active: false }).expect(200);
    expect(off.body.active).toBe(false);
    const audits = await prisma.auditLog.count({ where: { entity: 'Supplier', entityId: supplier.id } });
    expect(audits).toBeGreaterThanOrEqual(3);
  });

  it('validates input and keeps one supplier per TIN', async () => {
    await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'X', tin: '12345' }).expect(400);
    await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'X', paymentTermDays: -1 }).expect(400);
    await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: '' }).expect(400);
    await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'First', tin: '451848361' }).expect(201);
    const duplicate = await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'Second', tin: '451848361' }).expect(409);
    expect(duplicate.body.error.code).toBe('SUPPLIER_TIN_TAKEN');
  });

  it('needs purchases.manage to write, isolates companies', async () => {
    const cashier = await createTestUser({ companyId: company.company.id, roleId: company.roles.Cashier, branchIds: [company.hq.id] });
    await request(app).post('/api/v1/suppliers').set(cashier.auth).send({ name: 'Nope' }).expect(403);
    await request(app).get('/api/v1/suppliers').set(cashier.auth).expect(403);
    const auditor = await createTestUser({ companyId: company.company.id, roleId: company.roles.Auditor, branchIds: [company.hq.id] });
    await request(app).get('/api/v1/suppliers').set(auditor.auth).expect(200);

    const mine = await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'Private supplier' }).expect(201);
    const stranger = await createTestCompany('OTHER SUPPLIERS LTD');
    await request(app).get(`/api/v1/suppliers/${mine.body.id}`).set(stranger.admin.auth).expect(404);
    expect((await request(app).get('/api/v1/suppliers').set(stranger.admin.auth).expect(200)).body.total).toBe(0);
  });
});

describe('TIN lookup fills the supplier name', () => {
  it('lets a buyer (purchases.manage) use GET /rra/taxpayers/:tin', async () => {
    const vsdc = await startFakeVsdc();
    try {
      vsdc.reply(SELECT_CUSTOMER_PATH, () =>
        vsdcOk({ custList: [{ tin: '100600570', taxprNm: 'SAMPLE TAXPAYER LTD', taxprSttsCd: 'A', prvncNm: null, dstrtNm: null, sctrNm: null, locDesc: null }] }),
      );
      const withDevice = await createCompanyWithDevice(vsdc.url, 'SUPPLIER LOOKUP LTD');
      const stockKeeper = await createTestUser({ companyId: withDevice.company.id, roleId: withDevice.roles.StockKeeper, branchIds: [withDevice.hq.id] });
      const response = await request(app).get('/api/v1/rra/taxpayers/100600570').set(stockKeeper.auth).expect(200);
      expect(response.body.name).toBe('SAMPLE TAXPAYER LTD');
    } finally {
      await vsdc.close();
    }
  });
});

describe('findOrCreateByTin (RRA purchase inbox)', () => {
  it('is idempotent, also when called in parallel', async () => {
    const companyId = company.company.id;
    const first = await prisma.$transaction((tx) => findOrCreateByTin(tx, { companyId, tin: '999000099', name: 'RRA SUPPLIER' }));
    const again = await prisma.$transaction((tx) => findOrCreateByTin(tx, { companyId, tin: '999000099', name: 'Other name' }));
    expect(first.created).toBe(true);
    expect(again).toMatchObject({ created: false, supplier: { id: first.supplier.id, name: 'RRA SUPPLIER' } });

    const parallel = await Promise.all(
      [1, 2, 3].map(() => prisma.$transaction((tx) => findOrCreateByTin(tx, { companyId, tin: '888000088', name: 'PARALLEL LTD' }))),
    );
    expect(new Set(parallel.map((result) => result.supplier.id)).size).toBe(1);
    expect(parallel.filter((result) => result.created)).toHaveLength(1);
    expect(await prisma.supplier.count({ where: { companyId, tin: '888000088' } })).toBe(1);
  });
});

describe('supplier → item mapping', () => {
  it('maps a supplier item code so the second purchase resolves it without manual work', async () => {
    const companyId = company.company.id;
    const supplier = (await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'Mapping supplier', tin: '107397100' }).expect(201)).body as Supplier;
    const item = await createItem(companyId, 'Fanta 33cl');

    // First purchase: unknown code.
    expect(await prisma.$transaction((tx) => itemMaps.resolve(tx, supplier.id, 'SUP-FANTA'))).toBeNull();
    const mapped = await request(app).post(`/api/v1/suppliers/${supplier.id}/item-maps`).set(buyer.auth).send({ supplierItemCd: 'SUP-FANTA', itemId: item.id }).expect(200);
    expect(mapped.body).toMatchObject({ supplierItemCd: 'SUP-FANTA', itemId: item.id, itemName: 'Fanta 33cl' });

    // Second purchase: mapped automatically.
    expect(await prisma.$transaction((tx) => itemMaps.resolve(tx, supplier.id, 'SUP-FANTA'))).toBe(item.id);
    expect((await request(app).get(`/api/v1/suppliers/${supplier.id}`).set(buyer.auth).expect(200)).body.itemMapCount).toBe(1);

    // Re-map to another item replaces it.
    const other = await createItem(companyId, 'Fanta 50cl');
    await request(app).post(`/api/v1/suppliers/${supplier.id}/item-maps`).set(buyer.auth).send({ supplierItemCd: 'SUP-FANTA', itemId: other.id }).expect(200);
    expect(await prisma.$transaction((tx) => itemMaps.resolve(tx, supplier.id, 'SUP-FANTA'))).toBe(other.id);
    const list = await request(app).get(`/api/v1/suppliers/${supplier.id}/item-maps`).set(buyer.auth).expect(200);
    expect(list.body.data).toHaveLength(1);

    await request(app).delete(`/api/v1/suppliers/${supplier.id}/item-maps/SUP-FANTA`).set(buyer.auth).expect(204);
    expect(await prisma.$transaction((tx) => itemMaps.resolve(tx, supplier.id, 'SUP-FANTA'))).toBeNull();
    await request(app).delete(`/api/v1/suppliers/${supplier.id}/item-maps/SUP-FANTA`).set(buyer.auth).expect(404);
    expect(await prisma.auditLog.count({ where: { entity: 'SupplierItemMap', entityId: `${supplier.id}:SUP-FANTA` } })).toBe(3);
  });

  it('refuses an item of another company', async () => {
    const supplier = (await request(app).post('/api/v1/suppliers').set(buyer.auth).send({ name: 'Strict supplier' }).expect(201)).body as Supplier;
    const foreign = await createTestCompany('FOREIGN ITEMS LTD');
    const foreignItem = await createItem(foreign.company.id, 'Not yours');
    const response = await request(app).post(`/api/v1/suppliers/${supplier.id}/item-maps`).set(buyer.auth).send({ supplierItemCd: 'X1', itemId: foreignItem.id }).expect(422);
    expect(response.body.error.code).toBe('ITEM_INVALID');
  });
});
