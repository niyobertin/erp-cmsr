import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODE_CLASSES } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
const CLASS = '5059690800';
const ROWS = 50_000;
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let big: Company;
let cashier: Awaited<ReturnType<typeof createTestUser>>;

async function seedRraLists() {
  for (const [cls, name] of [
    [CODE_CLASSES.TAX_TYPE, 'Tax Type'],
    [CODE_CLASSES.COUNTRY, 'Country'],
    [CODE_CLASSES.QUANTITY_UNIT, 'Quantity Unit'],
    [CODE_CLASSES.PACKAGING_UNIT, 'Packing Unit'],
  ] as const) {
    await prisma.codeClass.upsert({ where: { cls }, create: { cls, name }, update: {} });
  }
  for (const [cls, cd] of [
    [CODE_CLASSES.TAX_TYPE, 'B'],
    [CODE_CLASSES.COUNTRY, 'RW'],
    [CODE_CLASSES.QUANTITY_UNIT, 'U'],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT'],
  ] as const) {
    await prisma.code.upsert({ where: { cls_cd: { cls, cd } }, create: { cls, cd, name: cd, active: true }, update: { active: true } });
  }
  await prisma.itemClass.upsert({ where: { code: CLASS }, create: { code: CLASS, name: 'Class', level: 4, taxTyCd: 'B' }, update: { active: true } });
}

beforeAll(async () => {
  await seedRraLists();
  big = await createTestCompany('LOOKUP 50K LTD');
  cashier = await createTestUser({ companyId: big.company.id, roleId: big.roles.Cashier, branchIds: [big.hq.id] });
  // 50 000 items with barcodes 8000000000001…; every 10th has priceL2.
  await prisma.$executeRaw`
    INSERT INTO "Item" ("companyId", "itemCd", "itemClsCd", "itemTyCd", "name", "originCountry", "pkgUnitCd", "qtyUnitCd", "taxTyCd", "barcode", "defaultPrice", "priceL2", "updatedAt")
    SELECT ${big.company.id}::uuid, 'RW2NTU' || lpad(n::text, 7, '0'), ${CLASS}, 'FINISHED_PRODUCT', 'Bulk item ' || n, 'RW', 'NT', 'U', 'B',
           (8000000000000 + n)::text, 1000, CASE WHEN n % 10 = 0 THEN 900 ELSE NULL END, now()
    FROM generate_series(1, ${ROWS}) AS n`;
  await prisma.itemSequence.create({ data: { companyId: big.company.id, prefix: 'RW2NTU', lastNo: ROWS } });
  await prisma.$executeRaw`ANALYZE "Item"`;
}, 120_000);
afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /items/lookup (CMSR-36)', () => {
  it('a customer in price group 2 gets priceL2; without a group or level the default price applies', async () => {
    const withLevel = await request(app).get('/api/v1/items/lookup?barcode=8000000000010&priceGroup=2').set(cashier.auth).expect(200);
    expect(withLevel.body).toMatchObject({ price: '900.00', priceGroup: 2, availableQty: '0.000', item: { barcode: '8000000000010' } });

    const noGroup = await request(app).get('/api/v1/items/lookup?barcode=8000000000010').set(cashier.auth).expect(200);
    expect(noGroup.body).toMatchObject({ price: '1000.00', priceGroup: null });

    const noLevel = await request(app).get('/api/v1/items/lookup?barcode=8000000000011&priceGroup=2').set(cashier.auth).expect(200);
    expect(noLevel.body).toMatchObject({ price: '1000.00', priceGroup: null });
  });

  it('answers 404 for an unknown barcode, 422 for an inactive item, 400 for a bad group; isolated per company', async () => {
    const missing = await request(app).get('/api/v1/items/lookup?barcode=NOPE').set(cashier.auth).expect(404);
    expect(missing.body.error.code).toBe('ITEM_NOT_FOUND');
    await prisma.item.updateMany({ where: { companyId: big.company.id, barcode: '8000000000020' }, data: { active: false } });
    const inactive = await request(app).get('/api/v1/items/lookup?barcode=8000000000020').set(cashier.auth).expect(422);
    expect(inactive.body.error.code).toBe('ITEM_INACTIVE');
    await request(app).get('/api/v1/items/lookup?barcode=8000000000010&priceGroup=6').set(cashier.auth).expect(400);

    const stranger = await createTestCompany('LOOKUP STRANGER LTD');
    await request(app).get('/api/v1/items/lookup?barcode=8000000000010').set(stranger.admin.auth).expect(404);
  });

  it(`returns within 200 ms on ${ROWS.toLocaleString('en')} items (p95 over 50 lookups)`, async () => {
    for (let warm = 0; warm < 5; warm += 1) await request(app).get('/api/v1/items/lookup?barcode=8000000000001').set(cashier.auth).expect(200);
    const timings: number[] = [];
    for (let i = 0; i < 50; i += 1) {
      const n = 1 + Math.floor(Math.random() * ROWS);
      if (n === 20) continue; // deactivated above
      const started = performance.now();
      await request(app).get(`/api/v1/items/lookup?barcode=${8000000000000 + n}`).set(cashier.auth).expect(200);
      timings.push(performance.now() - started);
    }
    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95) - 1]!;
    expect(p95).toBeLessThan(200);
  });

  it('the item list filters by category', async () => {
    const category = await prisma.category.create({ data: { companyId: big.company.id, name: 'Filtered' } });
    await prisma.item.updateMany({ where: { companyId: big.company.id, barcode: { in: ['8000000000001', '8000000000002'] } }, data: { categoryId: category.id } });
    const response = await request(app).get(`/api/v1/items?categoryId=${category.id}`).set(big.admin.auth).expect(200);
    expect(response.body.total).toBe(2);
  });

  it('an item can only be filed in an active category of its own company', async () => {
    const stranger = await createTestCompany('CATEGORY STRANGER LTD');
    const foreign = await prisma.category.create({ data: { companyId: stranger.company.id, name: 'Theirs' } });
    const base = { itemClsCd: CLASS, itemTyCd: 'FINISHED_PRODUCT', name: 'Filed', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '10' };
    const rejected = await request(app).post('/api/v1/items').set(big.admin.auth).send({ ...base, categoryId: foreign.id }).expect(422);
    expect(rejected.body.error.code).toBe('CATEGORY_INVALID');
    const mine = await prisma.category.create({ data: { companyId: big.company.id, name: 'Mine' } });
    const created = await request(app).post('/api/v1/items').set(big.admin.auth).send({ ...base, categoryId: mine.id }).expect(201);
    expect(created.body.categoryId).toBe(mine.id);
  });
});
