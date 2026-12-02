import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';

const app = createApp();
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;

beforeAll(async () => {
  await seedSaleCodeLists();
  setup = await createCompanyWithDevice('http://127.0.0.1:1', 'POS BOOTSTRAP LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /pos/bootstrap (CMSR-49)', () => {
  it('returns the active catalogue, payment methods, branch messages and settings, with ETag / 304', async () => {
    const cola = await createSaleItem(setup.company.id, { name: 'Cola', barcode: '6001001', defaultPrice: '800', priceL2: '700' });
    await createSaleItem(setup.company.id, { name: 'Old item', active: false });
    const cashier = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.Cashier, branchIds: [setup.hq.id] });
    const first = await request(app).get('/api/v1/pos/bootstrap').set(cashier.auth).expect(200);
    expect(first.body.items).toEqual([expect.objectContaining({ id: cola.id, name: 'Cola', barcode: '6001001', defaultPrice: '800.00', priceL2: '700.00', taxTyCd: 'B', availableQty: '0.000' })]);
    expect(first.body.paymentMethods).toEqual(expect.arrayContaining([{ cd: '01', name: 'CASH' }]));
    expect(first.body).toMatchObject({ branch: { bhfId: '00' }, company: { tradeName: 'POS BOOTSTRAP LTD' }, canOverridePrice: false, settings: { maxLineDiscountPct: 0 } });
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^"[\w-]{32}"$/);
    await request(app).get('/api/v1/pos/bootstrap').set(cashier.auth).set('If-None-Match', etag).expect(304);
    await createSaleItem(setup.company.id, { name: 'New drink' });
    const changed = await request(app).get('/api/v1/pos/bootstrap').set(cashier.auth).set('If-None-Match', etag).expect(200);
    expect(changed.headers.etag).not.toBe(etag);
    expect((await request(app).get('/api/v1/pos/bootstrap').set(setup.admin.auth).expect(200)).body.canOverridePrice).toBe(true);
    const keeper = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.StockKeeper, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/pos/bootstrap').set(keeper.auth).expect(403);
  });
});
