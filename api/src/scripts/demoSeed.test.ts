import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { CODE_CLASSES } from '@cmsr/shared';
import { DEMO_COMPANY, DEMO_ITEM_CLASS, DEMO_PASSWORD, DEMO_USERS, seedDemo } from './demoSeed.js';

const app = createApp();
afterAll(() => prisma.$disconnect());

describe('demo seed', () => {
  it('is idempotent and every documented login works with its role and branches', async () => {
    await seedDemo(prisma);
    const { companyId } = await seedDemo(prisma);

    expect(await prisma.branch.count({ where: { companyId } })).toBe(2);
    expect(await prisma.company.count({ where: { tin: DEMO_COMPANY.tin } })).toBe(1);
    expect(await prisma.item.count({ where: { companyId, name: 'Demo Product' } })).toBe(1);
    expect(
      await prisma.code.findUnique({ where: { cls_cd: { cls: CODE_CLASSES.TAX_TYPE, cd: 'B' } } }),
    ).toMatchObject({
      name: 'B-18.00%',
      active: true,
    });
    expect(await prisma.itemClass.findUnique({ where: { code: DEMO_ITEM_CLASS } })).toMatchObject({
      active: true,
      taxTyCd: 'B',
    });
    const product = await prisma.item.findFirstOrThrow({
      where: { companyId, name: 'Demo Product' },
    });
    expect(product.itemCd).toMatch(/^RW2NTU\d{7}$/);

    for (const demo of DEMO_USERS) {
      const login = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: demo.username, password: DEMO_PASSWORD })
        .expect(200);
      const me = await request(app)
        .get('/api/v1/auth/me')
        .set('authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);
      expect(me.body.roleName).toBe(demo.role);
      expect(me.body.branches.map((branch: { bhfId: string }) => branch.bhfId).sort()).toEqual(
        [...demo.branches].sort(),
      );
      await request(app)
        .post('/api/v1/auth/pin-unlock')
        .set('authorization', `Bearer ${login.body.accessToken}`)
        .send({ pin: demo.pin })
        .expect(200);
    }
  });
});
