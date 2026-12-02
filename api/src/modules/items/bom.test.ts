import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CODE_CLASSES, bomUnitCost, type CreateItemInput } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { toSaveItemCompositionReq } from './item.composition.js';

const app = createApp();
const CLASS = '5059690800';
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let main: Company;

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
    [CODE_CLASSES.QUANTITY_UNIT, 'KG'],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT'],
  ] as const) {
    await prisma.code.upsert({ where: { cls_cd: { cls, cd } }, create: { cls, cd, name: cd, active: true }, update: { active: true } });
  }
  await prisma.itemClass.upsert({ where: { code: CLASS }, create: { code: CLASS, name: 'Class', level: 4, taxTyCd: 'B' }, update: { active: true } });
}

async function item(overrides: Partial<CreateItemInput> = {}) {
  const response = await request(app)
    .post('/api/v1/items')
    .set(main.admin.auth)
    .send({ itemClsCd: CLASS, itemTyCd: 'RAW_MATERIAL', name: 'Flour', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'KG', taxTyCd: 'B', defaultPrice: '1000', ...overrides })
    .expect(201);
  return response.body as { id: string; itemCd: string };
}

const put = (parentId: string, components: { componentItemId: string; qty: string | number }[], company: Company = main) =>
  request(app).put(`/api/v1/items/${parentId}/components`).set(company.admin.auth).send({ components });

beforeAll(async () => {
  await seedRraLists();
  main = await createTestCompany('BOM LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('bill of materials (CMSR-37)', () => {
  it('saves components and computes the unit cost (Σ qty × costPrice, rounded at the end)', async () => {
    const bread = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'Bread', qtyUnitCd: 'U' });
    const flour = await item({ name: 'Flour', costPrice: '1200.50' });
    const yeast = await item({ name: 'Yeast', costPrice: '333.33' });
    const saved = await put(bread.id, [
      { componentItemId: flour.id, qty: '0.250' },
      { componentItemId: yeast.id, qty: 0.015 },
    ]).expect(200);
    // 0.25 × 1200.50 = 300.125 ; 0.015 × 333.33 = 4.99995 ; total 305.12495 → 305.12
    expect(saved.body.unitCost).toBe('305.12');
    expect(saved.body.components.map((line: { name: string; qty: string; lineCost: string }) => [line.name, line.qty, line.lineCost])).toEqual([
      ['Flour', '0.250', '300.13'],
      ['Yeast', '0.015', '5.00'],
    ]);

    const cost = await request(app).get(`/api/v1/items/${bread.id}/bom-cost`).set(main.admin.auth).expect(200);
    expect(cost.body.unitCost).toBe('305.12');
    const listed = await request(app).get(`/api/v1/items/${bread.id}/components`).set(main.admin.auth).expect(200);
    expect(listed.body.components).toHaveLength(2);
  });

  it('bomUnitCost uses decimals, not floats', () => {
    expect(bomUnitCost([{ qty: '0.1', costPrice: '0.2' }, { qty: '0.2', costPrice: '0.1' }]).toFixed(2)).toBe('0.04');
    expect(bomUnitCost([]).toFixed(2)).toBe('0.00');
  });

  it('rejects A → B → A, longer cycles and self-reference', async () => {
    const a = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'A' });
    const b = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'B' });
    const c = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'C' });
    await put(a.id, [{ componentItemId: b.id, qty: '1' }]).expect(200);
    const back = await put(b.id, [{ componentItemId: a.id, qty: '1' }]).expect(409);
    expect(back.body.error.code).toBe('BOM_CYCLE');
    expect(back.body.error.message).toContain(`${b.itemCd} → ${a.itemCd} → ${b.itemCd}`);

    await put(b.id, [{ componentItemId: c.id, qty: '2' }]).expect(200);
    const longer = await put(c.id, [{ componentItemId: a.id, qty: '1' }]).expect(409);
    expect(longer.body.error.code).toBe('BOM_CYCLE');

    const self = await put(a.id, [{ componentItemId: a.id, qty: '1' }]).expect(409);
    expect(self.body.error.code).toBe('BOM_SELF_REFERENCE');
  });

  it('replaces the list atomically: a bad line leaves the old list untouched; [] clears it', async () => {
    const juice = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'Juice' });
    const mango = await item({ name: 'Mango' });
    const sugar = await item({ name: 'Sugar' });
    const service = await item({ itemTyCd: 'SERVICE', name: 'Delivery', qtyUnitCd: 'U' });
    await put(juice.id, [{ componentItemId: mango.id, qty: '2' }]).expect(200);

    const rejected = await put(juice.id, [
      { componentItemId: sugar.id, qty: '0.1' },
      { componentItemId: service.id, qty: '1' },
    ]).expect(422);
    expect(rejected.body.error.code).toBe('BOM_COMPONENT_SERVICE');
    let rows = await prisma.itemComponent.findMany({ where: { parentItemId: juice.id } });
    expect(rows.map((row) => [row.componentItemId, row.qty.toFixed(3)])).toEqual([[mango.id, '2.000']]);

    await put(juice.id, [{ componentItemId: sugar.id, qty: '0.1' }]).expect(200);
    rows = await prisma.itemComponent.findMany({ where: { parentItemId: juice.id } });
    expect(rows.map((row) => row.componentItemId)).toEqual([sugar.id]);

    await put(juice.id, []).expect(200);
    expect(await prisma.itemComponent.count({ where: { parentItemId: juice.id } })).toBe(0);
  });

  it('validates quantities, duplicates, services as parents, unknown and foreign components', async () => {
    const cake = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'Cake' });
    const egg = await item({ name: 'Egg' });
    await put(cake.id, [{ componentItemId: egg.id, qty: '0' }]).expect(400);
    await put(cake.id, [{ componentItemId: egg.id, qty: '1.2345' }]).expect(400);
    await put(cake.id, [
      { componentItemId: egg.id, qty: '1' },
      { componentItemId: egg.id, qty: '2' },
    ]).expect(400);

    const service = await item({ itemTyCd: 'SERVICE', name: 'Baking service', qtyUnitCd: 'U' });
    const parentService = await put(service.id, [{ componentItemId: egg.id, qty: '1' }]).expect(422);
    expect(parentService.body.error.code).toBe('BOM_PARENT_SERVICE');

    const stranger = await createTestCompany('BOM STRANGER LTD');
    const foreign = await put(cake.id, [{ componentItemId: egg.id, qty: '1' }], stranger).expect(404);
    expect(foreign.body.error.code).toBe('ITEM_NOT_FOUND');
    const unknown = await put(cake.id, [{ componentItemId: '00000000-0000-4000-8000-000000000000', qty: '1' }]).expect(422);
    expect(unknown.body.error.code).toBe('BOM_COMPONENT_NOT_FOUND');
  });

  it('writes need items.manage; readers can see the composition', async () => {
    const cashier = await createTestUser({ companyId: main.company.id, roleId: main.roles.Cashier, branchIds: [main.hq.id] });
    const tea = await item({ itemTyCd: 'FINISHED_PRODUCT', name: 'Tea' });
    await request(app).get(`/api/v1/items/${tea.id}/components`).set(cashier.auth).expect(200);
    await request(app).put(`/api/v1/items/${tea.id}/components`).set(cashier.auth).send({ components: [] }).expect(403);
  });

  it('saveItemComposition mapper (flag off by default): one line per component, qty as a number', () => {
    expect(
      toSaveItemCompositionReq(
        { itemCd: 'RW2NTU0000001' },
        {
          parentItemId: 'p',
          unitCost: '0',
          components: [{ componentItemId: 'c', itemCd: 'RW1NTKG0000001', name: 'Flour', qtyUnitCd: 'KG', active: true, qty: '0.250', costPrice: '0', lineCost: '0' }],
        },
        { username: 'admin', fullName: 'Admin' },
      ),
    ).toEqual([{ itemCd: 'RW2NTU0000001', cpstItemCd: 'RW1NTKG0000001', cpstQty: 0.25, regrNm: 'Admin', regrId: 'admin' }]);
  });
});
