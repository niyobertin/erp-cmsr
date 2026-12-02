import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CategoryDto } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let main: Company;
let other: Company;

const createCategory = (company: Company, name: string, parentId?: string | null) =>
  request(app).post('/api/v1/categories').set(company.admin.auth).send({ name, parentId });

async function newCategory(company: Company, name: string, parentId?: string | null): Promise<CategoryDto> {
  return (await createCategory(company, name, parentId).expect(201)).body as CategoryDto;
}

beforeAll(async () => {
  main = await createTestCompany('CATEGORIES LTD');
  other = await createTestCompany('OTHER CATEGORIES LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('/categories (CMSR-36)', () => {
  it('returns the company tree with children sorted by name; other companies see nothing', async () => {
    const drinks = await newCategory(main, 'Drinks');
    await newCategory(main, 'Sodas', drinks.id);
    await newCategory(main, 'Beers', drinks.id);
    const response = await request(app).get('/api/v1/categories').set(main.admin.auth).expect(200);
    const node = (response.body.data as CategoryDto[]).find((row) => row.id === drinks.id)!;
    expect(node.children.map((child) => child.name)).toEqual(['Beers', 'Sodas']);

    const foreign = await request(app).get('/api/v1/categories').set(other.admin.auth).expect(200);
    expect(foreign.body.data).toEqual([]);
  });

  it('rejects a move that would create a cycle (409), allows a valid move', async () => {
    const a = await newCategory(main, 'Cycle A');
    const b = await newCategory(main, 'Cycle B', a.id);
    const c = await newCategory(main, 'Cycle C', b.id);

    const self = await request(app).put(`/api/v1/categories/${a.id}`).set(main.admin.auth).send({ name: 'Cycle A', parentId: a.id }).expect(409);
    expect(self.body.error.code).toBe('CATEGORY_CYCLE');
    const deep = await request(app).put(`/api/v1/categories/${a.id}`).set(main.admin.auth).send({ name: 'Cycle A', parentId: c.id }).expect(409);
    expect(deep.body.error.code).toBe('CATEGORY_CYCLE');

    const moved = await request(app).put(`/api/v1/categories/${c.id}`).set(main.admin.auth).send({ name: 'Cycle C renamed', parentId: null }).expect(200);
    expect(moved.body).toMatchObject({ name: 'Cycle C renamed', parentId: null });
  });

  it('sibling names are unique ignoring case; the same name is fine under another parent', async () => {
    const parent = await newCategory(main, 'Food');
    await newCategory(main, 'Snacks', parent.id);
    const duplicate = await createCategory(main, 'snacks', parent.id).expect(409);
    expect(duplicate.body.error.code).toBe('CATEGORY_NAME_TAKEN');
    await newCategory(main, 'Snacks', null);
  });

  it('cannot deactivate a category with active subcategories; another company\'s parent is invalid', async () => {
    const parent = await newCategory(main, 'Household');
    const child = await newCategory(main, 'Cleaning', parent.id);
    const blocked = await request(app).patch(`/api/v1/categories/${parent.id}/active`).set(main.admin.auth).send({ active: false }).expect(409);
    expect(blocked.body.error.code).toBe('CATEGORY_HAS_ACTIVE_CHILDREN');
    await request(app).patch(`/api/v1/categories/${child.id}/active`).set(main.admin.auth).send({ active: false }).expect(200);
    await request(app).patch(`/api/v1/categories/${parent.id}/active`).set(main.admin.auth).send({ active: false }).expect(200);
    const hidden = await request(app).get('/api/v1/categories').set(main.admin.auth).expect(200);
    expect((hidden.body.data as CategoryDto[]).some((row) => row.id === parent.id)).toBe(false);
    const all = await request(app).get('/api/v1/categories?includeInactive=true').set(main.admin.auth).expect(200);
    expect((all.body.data as CategoryDto[]).some((row) => row.id === parent.id)).toBe(true);

    const foreign = await createCategory(other, 'Sneaky', parent.id).expect(422);
    expect(foreign.body.error.code).toBe('CATEGORY_PARENT_INVALID');
    await request(app).put(`/api/v1/categories/${parent.id}`).set(other.admin.auth).send({ name: 'x' }).expect(404);
  });

  it('writes need items.manage; categories are never deleted (DB trigger)', async () => {
    const cashier = await createTestUser({ companyId: main.company.id, roleId: main.roles.Cashier, branchIds: [main.hq.id] });
    await request(app).get('/api/v1/categories').set(cashier.auth).expect(200);
    await request(app).post('/api/v1/categories').set(cashier.auth).send({ name: 'Nope' }).expect(403);
    const row = await newCategory(main, 'Keep me');
    await expect(prisma.category.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});
