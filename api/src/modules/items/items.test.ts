import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODE_CLASSES, type CreateItemInput } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let main: Company;

const ACTIVE_CLASS = '5059690800';
const INACTIVE_CLASS = '5059690899';

/** The synced RRA lists the items module validates against (CMSR-25/26), as upserts so other test files are unaffected. */
async function seedRraLists() {
  const classes: Record<string, string> = {
    [CODE_CLASSES.TAX_TYPE]: 'Tax Type',
    [CODE_CLASSES.COUNTRY]: 'Country',
    [CODE_CLASSES.QUANTITY_UNIT]: 'Quantity Unit',
    [CODE_CLASSES.PACKAGING_UNIT]: 'Packing Unit',
  };
  for (const [cls, name] of Object.entries(classes)) {
    await prisma.codeClass.upsert({ where: { cls }, create: { cls, name }, update: {} });
  }
  const codes: [string, string, boolean][] = [
    [CODE_CLASSES.TAX_TYPE, 'A', true],
    [CODE_CLASSES.TAX_TYPE, 'B', true],
    [CODE_CLASSES.TAX_TYPE, 'C', true],
    [CODE_CLASSES.TAX_TYPE, 'D', true],
    [CODE_CLASSES.COUNTRY, 'RW', true],
    [CODE_CLASSES.COUNTRY, 'KE', true],
    [CODE_CLASSES.QUANTITY_UNIT, 'U', true],
    [CODE_CLASSES.QUANTITY_UNIT, 'BA', true],
    [CODE_CLASSES.QUANTITY_UNIT, 'KG', true],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT', true],
    [CODE_CLASSES.PACKAGING_UNIT, 'BX', true],
    [CODE_CLASSES.PACKAGING_UNIT, 'QQ', false],
  ];
  for (const [cls, cd, active] of codes) {
    await prisma.code.upsert({
      where: { cls_cd: { cls, cd } },
      create: { cls, cd, name: cd, active },
      update: { active },
    });
  }
  await prisma.itemClass.upsert({
    where: { code: ACTIVE_CLASS },
    create: { code: ACTIVE_CLASS, name: 'Bottled water', level: 4, taxTyCd: 'B' },
    update: { active: true },
  });
  await prisma.itemClass.upsert({
    where: { code: INACTIVE_CLASS },
    create: { code: INACTIVE_CLASS, name: 'Retired class', level: 4, active: false },
    update: { active: false },
  });
}

const body = (overrides: Partial<CreateItemInput> = {}): CreateItemInput => ({
  itemClsCd: ACTIVE_CLASS,
  itemTyCd: 'FINISHED_PRODUCT',
  name: 'Mineral water 500ml',
  originCountry: 'RW',
  pkgUnitCd: 'NT',
  qtyUnitCd: 'U',
  taxTyCd: 'B',
  defaultPrice: '500.00',
  ...overrides,
});

const create = (company: Company, overrides: Partial<CreateItemInput> = {}) =>
  request(app).post('/api/v1/items').set(company.admin.auth).send(body(overrides));

beforeAll(async () => {
  await seedRraLists();
  main = await createTestCompany('ITEMS LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /items: automatic itemCd (CMSR-34, RRA #27, T03)', () => {
  it('gives a new finished RW/NT/U item RW2NTU0000001, then RW2NTU0000002', async () => {
    const first = await create(main).expect(201);
    expect(first.body).toMatchObject({
      itemCd: 'RW2NTU0000001',
      itemTyCd: 'FINISHED_PRODUCT',
      defaultPrice: '500.00',
      costPrice: '0.00',
      syncStatus: 'PENDING',
      active: true,
      locked: false,
    });
    const second = await create(main, { name: 'Mineral water 1L' }).expect(201);
    expect(second.body.itemCd).toBe('RW2NTU0000002');

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'Item', entityId: first.body.id },
    });
    expect(log).toMatchObject({
      action: 'CREATE',
      userId: main.admin.user.id,
      after: expect.objectContaining({ itemCd: 'RW2NTU0000001' }),
    });
  });

  it('keeps one sequence per prefix (origin, type, packaging unit, quantity unit)', async () => {
    const company = await createTestCompany('PREFIX LTD');
    expect(
      (
        await create(company, {
          itemTyCd: 'RAW_MATERIAL',
          pkgUnitCd: 'BX',
          qtyUnitCd: 'KG',
        }).expect(201)
      ).body.itemCd,
    ).toBe('RW1BXKG0000001');
    expect(
      (await create(company, { itemTyCd: 'SERVICE', qtyUnitCd: 'BA' }).expect(201)).body.itemCd,
    ).toBe('RW3NTBA0000001');
    expect((await create(company, { originCountry: 'ke' }).expect(201)).body.itemCd).toBe(
      'KE2NTU0000001',
    );
    expect((await create(company).expect(201)).body.itemCd).toBe('RW2NTU0000001');
    expect(
      (
        await create(company, {
          itemTyCd: 'RAW_MATERIAL',
          pkgUnitCd: 'BX',
          qtyUnitCd: 'KG',
        }).expect(201)
      ).body.itemCd,
    ).toBe('RW1BXKG0000002');
  });

  it('gives 20 parallel creates on the same prefix unique, sequential codes', async () => {
    const company = await createTestCompany('PARALLEL LTD');
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) => create(company, { name: `Parallel ${i}` })),
    );
    expect(responses.map((response) => response.status)).toEqual(Array(20).fill(201));
    const codes = responses.map((response) => response.body.itemCd as string).sort();
    expect(codes).toEqual(
      Array.from({ length: 20 }, (_, i) => `RW2NTU${String(i + 1).padStart(7, '0')}`),
    );
    expect(
      await prisma.itemSequence.findUniqueOrThrow({
        where: { companyId_prefix: { companyId: company.company.id, prefix: 'RW2NTU' } },
      }),
    ).toMatchObject({
      lastNo: 20,
    });
  });

  it('does not use up a number when the create fails (no gaps)', async () => {
    const company = await createTestCompany('NO GAPS LTD');
    await create(company, { barcode: '6009801234567' }).expect(201);
    const duplicate = await create(company, { barcode: '6009801234567' }).expect(409);
    expect(duplicate.body.error.code).toBe('BARCODE_TAKEN');
    expect((await create(company).expect(201)).body.itemCd).toBe('RW2NTU0000002');
  });

  it('numbers each company separately and hides items of other companies', async () => {
    const other = await createTestCompany('OTHER ITEMS LTD');
    const mine = await create(other).expect(201);
    expect(mine.body.itemCd).toBe('RW2NTU0000001');
    await request(app).get(`/api/v1/items/${mine.body.id}`).set(main.admin.auth).expect(404);
    await request(app)
      .put(`/api/v1/items/${mine.body.id}`)
      .set(main.admin.auth)
      .send(body())
      .expect(404);
    await request(app)
      .patch(`/api/v1/items/${mine.body.id}/active`)
      .set(main.admin.auth)
      .send({ active: false })
      .expect(404);
    const list = await request(app).get('/api/v1/items').set(main.admin.auth).expect(200);
    expect(list.body.data.map((item: { id: string }) => item.id)).not.toContain(mine.body.id);
  });

  it('ignores any itemCd in the create body (400, the server generates it)', async () => {
    const response = await request(app)
      .post('/api/v1/items')
      .set(main.admin.auth)
      .send({ ...body(), itemCd: 'RW2NTU9999999' })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('validation', () => {
  it.each([
    ['default price 0', { defaultPrice: '0' }, 'defaultPrice'],
    ['default price with 3 decimals', { defaultPrice: '1.005' }, 'defaultPrice'],
    ['negative group price', { priceL1: '-1' }, 'priceL1'],
    ['negative safety stock', { safetyQty: '-2' }, 'safetyQty'],
    ['tax type E', { taxTyCd: 'E' as 'A' }, 'taxTyCd'],
    ['service with a barcode', { itemTyCd: 'SERVICE' as const, barcode: 'SVC-1' }, 'barcode'],
    ['service with a batch number', { itemTyCd: 'SERVICE' as const, batchNo: 'B1' }, 'batchNo'],
    ['service with a safety stock', { itemTyCd: 'SERVICE' as const, safetyQty: '5' }, 'safetyQty'],
    ['service tracking expiry', { itemTyCd: 'SERVICE' as const, trackExpiry: true }, 'trackExpiry'],
    ['missing name', { name: ' ' }, 'name'],
  ])('rejects %s with 400', async (_label, overrides, field) => {
    const response = await create(main, overrides).expect(400);
    expect(response.body.error.details.fieldErrors[field]).toBeDefined();
  });

  it.each([
    ['inactive item class', { itemClsCd: INACTIVE_CLASS }, 'ITEM_CLASS_INVALID', 'itemClsCd'],
    ['unknown item class', { itemClsCd: '1234' }, 'ITEM_CLASS_INVALID', 'itemClsCd'],
    ['unknown origin', { originCountry: 'ZZ' }, 'RRA_CODE_INVALID', 'originCountry'],
    ['inactive packaging unit', { pkgUnitCd: 'QQ' }, 'RRA_CODE_INVALID', 'pkgUnitCd'],
    ['unknown quantity unit', { qtyUnitCd: 'XYZ' }, 'RRA_CODE_INVALID', 'qtyUnitCd'],
  ])('rejects an %s with 422', async (_label, overrides, code, field) => {
    const response = await create(main, overrides).expect(422);
    expect(response.body.error).toMatchObject({
      code,
      details: expect.objectContaining({ field }),
    });
  });

  it('accepts group prices of 0, a safety stock and empty optional fields', async () => {
    const response = await create(main, {
      priceL1: '0',
      priceL2: '450.5',
      priceL3: '',
      safetyQty: '12.5',
      barcode: '',
      batchNo: 'B-01',
    }).expect(201);
    expect(response.body).toMatchObject({
      priceL1: '0.00',
      priceL2: '450.50',
      priceL3: null,
      safetyQty: '12.50',
      barcode: null,
      batchNo: 'B-01',
    });
  });
});

describe('PUT /items/:id: itemCd and RRA keys are immutable', () => {
  it('never changes the itemCd: another value answers 409, the same value is accepted', async () => {
    const item = (await create(main, { name: 'Juice' }).expect(201)).body;
    const conflict = await request(app)
      .put(`/api/v1/items/${item.id}`)
      .set(main.admin.auth)
      .send({ ...body(), itemCd: 'RW2NTU0999999' })
      .expect(409);
    expect(conflict.body.error.code).toBe('ITEM_CODE_READ_ONLY');

    const updated = await request(app)
      .put(`/api/v1/items/${item.id}`)
      .set(main.admin.auth)
      .send({ ...body({ name: 'Orange juice', defaultPrice: '800' }), itemCd: item.itemCd })
      .expect(200);
    expect(updated.body).toMatchObject({
      itemCd: item.itemCd,
      name: 'Orange juice',
      defaultPrice: '800.00',
    });
  });

  it('allows correcting units before the item reaches RRA, keeping the original itemCd', async () => {
    const item = (await create(main, { name: 'Sugar' }).expect(201)).body;
    const updated = await request(app)
      .put(`/api/v1/items/${item.id}`)
      .set(main.admin.auth)
      .send(body({ name: 'Sugar', pkgUnitCd: 'BX', qtyUnitCd: 'KG' }))
      .expect(200);
    expect(updated.body).toMatchObject({ itemCd: item.itemCd, pkgUnitCd: 'BX', qtyUnitCd: 'KG' });
  });

  it('answers 409 ITEM_LOCKED for type, origin and units once sent to RRA; other edits re-queue the item', async () => {
    const item = (await create(main, { name: 'Rice' }).expect(201)).body;
    await prisma.item.update({ where: { id: item.id }, data: { syncStatus: 'SENT' } });

    for (const change of [
      { itemTyCd: 'RAW_MATERIAL' as const },
      { originCountry: 'KE' },
      { pkgUnitCd: 'BX' },
      { qtyUnitCd: 'KG' },
    ]) {
      const response = await request(app)
        .put(`/api/v1/items/${item.id}`)
        .set(main.admin.auth)
        .send(body({ name: 'Rice', ...change }))
        .expect(409);
      expect(response.body.error).toMatchObject({
        code: 'ITEM_LOCKED',
        details: { fields: [Object.keys(change)[0]] },
      });
    }

    const renamed = await request(app)
      .put(`/api/v1/items/${item.id}`)
      .set(main.admin.auth)
      .send(body({ name: 'Basmati rice' }))
      .expect(200);
    expect(renamed.body).toMatchObject({
      name: 'Basmati rice',
      syncStatus: 'PENDING',
      locked: true,
    });

    // Still locked after the edit put it back in the queue.
    await request(app)
      .put(`/api/v1/items/${item.id}`)
      .set(main.admin.auth)
      .send(body({ name: 'Basmati rice', pkgUnitCd: 'BX' }))
      .expect(409);
  });

  it('rejects a direct database change of itemCd and any delete (trigger)', async () => {
    const item = (await create(main, { name: 'Trigger test' }).expect(201)).body;
    await expect(
      prisma.item.update({ where: { id: item.id }, data: { itemCd: 'RW2NTU0000999' } }),
    ).rejects.toThrow(/itemCd is read-only/);
    await expect(prisma.item.delete({ where: { id: item.id } })).rejects.toThrow(
      /cannot be deleted/,
    );
  });
});

describe('deactivate instead of delete', () => {
  it('deactivates and reactivates with PATCH /items/:id/active and audits it', async () => {
    const item = (await create(main, { name: 'Old soap' }).expect(201)).body;
    const off = await request(app)
      .patch(`/api/v1/items/${item.id}/active`)
      .set(main.admin.auth)
      .send({ active: false })
      .expect(200);
    expect(off.body.active).toBe(false);

    const inactive = await request(app)
      .get('/api/v1/items?active=false')
      .set(main.admin.auth)
      .expect(200);
    expect(inactive.body.data.map((row: { id: string }) => row.id)).toContain(item.id);
    const active = await request(app)
      .get('/api/v1/items?active=true')
      .set(main.admin.auth)
      .expect(200);
    expect(active.body.data.map((row: { id: string }) => row.id)).not.toContain(item.id);

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'Item', entityId: item.id, action: 'UPDATE' },
    });
    expect(log).toMatchObject({ before: { active: true }, after: { active: false } });

    await request(app)
      .patch(`/api/v1/items/${item.id}/active`)
      .set(main.admin.auth)
      .send({ active: true })
      .expect(200);
  });

  it('has no DELETE route', async () => {
    const item = (await create(main, { name: 'Keep me' }).expect(201)).body;
    await request(app).delete(`/api/v1/items/${item.id}`).set(main.admin.auth).expect(404);
    expect(await prisma.item.count({ where: { id: item.id } })).toBe(1);
  });
});

describe('GET /items', () => {
  it('searches name, itemCd and barcode, filters by type and paginates', async () => {
    const company = await createTestCompany('SEARCH LTD');
    const tea = (await create(company, { name: 'Green tea', barcode: 'TEA-123' }).expect(201)).body;
    const service = (await create(company, { name: 'Delivery', itemTyCd: 'SERVICE' }).expect(201))
      .body;
    await create(company, { name: 'Coffee beans' }).expect(201);

    const get = (query: string) =>
      request(app).get(`/api/v1/items${query}`).set(company.admin.auth).expect(200);
    expect((await get('?q=green')).body.data.map((row: { id: string }) => row.id)).toEqual([
      tea.id,
    ]);
    expect((await get('?q=tea-1')).body.data.map((row: { id: string }) => row.id)).toEqual([
      tea.id,
    ]);
    expect(
      (await get(`?q=${service.itemCd}`)).body.data.map((row: { id: string }) => row.id),
    ).toEqual([service.id]);
    expect((await get('?type=SERVICE')).body.data.map((row: { id: string }) => row.id)).toEqual([
      service.id,
    ]);

    const page = (await get('?page=2&pageSize=2')).body;
    expect(page).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(page.data).toHaveLength(1);
  });

  it('returns one item and its stock per assigned branch (0 before any movement)', async () => {
    const item = (await create(main, { name: 'Stocked' }).expect(201)).body;
    expect(
      (await request(app).get(`/api/v1/items/${item.id}`).set(main.admin.auth).expect(200)).body
        .itemCd,
    ).toBe(item.itemCd);
    expect(
      (await request(app).get(`/api/v1/items/${item.id}/stock`).set(main.admin.auth).expect(200))
        .body,
    ).toEqual([{ branchId: main.hq.id, branchName: main.hq.name, bhfId: '00', quantity: '0.000' }]);
  });
});

describe('permissions', () => {
  it('lets a Cashier and an Auditor read but only items.manage write', async () => {
    const cashier = await createTestUser({
      role: 'Cashier',
      companyId: main.company.id,
      branchIds: [main.hq.id],
    });
    const auditor = await createTestUser({
      role: 'Auditor',
      companyId: main.company.id,
      branchIds: [main.hq.id],
    });
    const keeper = await createTestUser({
      role: 'StockKeeper',
      companyId: main.company.id,
      branchIds: [main.hq.id],
    });

    await request(app).get('/api/v1/items').set(cashier.auth).expect(200);
    await request(app).get('/api/v1/items').set(auditor.auth).expect(200);
    await request(app).post('/api/v1/items').set(cashier.auth).send(body()).expect(403);
    await request(app).post('/api/v1/items').set(auditor.auth).send(body()).expect(403);
    await request(app)
      .post('/api/v1/items')
      .set(keeper.auth)
      .send(body({ name: 'By stock keeper' }))
      .expect(201);
  });
});
