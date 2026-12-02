import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { invalidateRolePermissions } from '../lib/permissionCache.js';
import { createTestCompany, createTestUser } from '../test/helpers.js';
import { requireAuth } from './auth.js';
import { branchScope } from './branchScope.js';
import { errorHandler } from './errorHandler.js';
import { readOnlyForAuditor } from './readOnlyForAuditor.js';
import { requirePermission } from './requirePermission.js';

// Stand-in routes for features that arrive in later steps, wired exactly like real ones.
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(requireAuth, readOnlyForAuditor);
  app.post('/sales', requirePermission(P.SALES_CREATE), (_req, res) => res.sendStatus(201));
  app.post('/sales/:id/refunds', requirePermission(P.SALES_REFUND), (_req, res) => res.sendStatus(201));
  app.post('/sales/training', requirePermission(P.SALES_TRAINING), (_req, res) => res.sendStatus(201));
  app.post('/stock/adjustments', requirePermission(P.STOCK_ADJUST), (_req, res) => res.sendStatus(201));
  app.get('/reports', requirePermission(P.REPORTS_ALL, P.AUDIT_VIEW), (_req, res) => res.sendStatus(200));
  app.post('/reports/export', requirePermission(P.REPORTS_ALL), (_req, res) => res.sendStatus(201));
  app.get('/branch-data', requirePermission(P.REPORTS_ALL), branchScope, (req, res) => res.json({ branchId: req.branchId }));
  app.use(errorHandler);
  return app;
}

const app = buildApp();

afterAll(() => prisma.$disconnect());

describe('requirePermission', () => {
  it('rejects unauthenticated requests with 401', async () => {
    await request(app).post('/sales').expect(401);
  });

  it('lets a cashier sell but not refund or adjust stock (403)', async () => {
    const { auth } = await createTestUser({ role: 'Cashier' });
    await request(app).post('/sales').set(auth).expect(201);
    const refund = await request(app).post('/sales/1/refunds').set(auth).expect(403);
    expect(refund.body.error).toMatchObject({ code: 'FORBIDDEN', details: { required: ['sales.refund'] } });
    await request(app).post('/stock/adjustments').set(auth).expect(403);
  });

  it('lets a manager refund and adjust stock', async () => {
    const { auth } = await createTestUser({ role: 'Manager' });
    await request(app).post('/sales/1/refunds').set(auth).expect(201);
    await request(app).post('/stock/adjustments').set(auth).expect(201);
  });

  it('reaches training mode only through sales.training (RRA #42)', async () => {
    const role = await prisma.role.create({
      data: {
        name: `SalesOnly-${randomUUID().slice(0, 8)}`,
        permissions: { create: [{ permissionCode: P.SALES_CREATE }] },
      },
    });
    const salesOnly = await createTestUser({ roleId: role.id });
    await request(app).post('/sales').set(salesOnly.auth).expect(201);
    await request(app).post('/sales/training').set(salesOnly.auth).expect(403);

    const cashier = await createTestUser({ role: 'Cashier' });
    await request(app).post('/sales/training').set(cashier.auth).expect(201);
  });

  it('denies everything to a user without a role', async () => {
    const { auth } = await createTestUser({ role: null });
    await request(app).post('/sales').set(auth).expect(403);
    await request(app).get('/reports').set(auth).expect(403);
  });

  it('sees permission changes after the cache is invalidated', async () => {
    const role = await prisma.role.create({ data: { name: `Temp-${randomUUID().slice(0, 8)}` } });
    const { auth } = await createTestUser({ roleId: role.id });
    await request(app).post('/stock/adjustments').set(auth).expect(403);
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionCode: P.STOCK_ADJUST } });
    invalidateRolePermissions(role.id);
    await request(app).post('/stock/adjustments').set(auth).expect(201);
  });

  it('refuses unknown codes when routes are defined', () => {
    expect(() => requirePermission('sales.nope' as never)).toThrow(/known permission codes/);
  });
});

describe('Auditor is read-only everywhere', () => {
  it('can read but any write is 403, even with a matching permission', async () => {
    const { auth } = await createTestUser({ role: 'Auditor' });
    await request(app).get('/reports').set(auth).expect(200);
    const write = await request(app).post('/reports/export').set(auth).expect(403);
    expect(write.body.error.code).toBe('READ_ONLY_ROLE');
    for (const method of ['put', 'patch', 'delete'] as const) {
      await request(app)[method]('/reports').set(auth).expect(403);
    }
  });
});

describe('branchScope', () => {
  let allowed: string;
  let other: string;
  let foreign: string;
  let companyId: string;

  beforeAll(async () => {
    const { company, hq } = await createTestCompany('SCOPE CO LTD');
    allowed = hq.id;
    companyId = company.id;
    other = (await prisma.branch.create({ data: { companyId: company.id, bhfId: '01', name: 'Second' } })).id;
    foreign = (await createTestCompany('FOREIGN CO LTD')).hq.id;
  });

  it('uses the token branch when no header is sent', async () => {
    const { auth } = await createTestUser({ role: 'Manager', branchIds: [allowed] });
    const response = await request(app).get('/branch-data').set(auth).expect(200);
    expect(response.body.branchId).toBe(allowed);
  });

  it('accepts an assigned branch in x-branch-id', async () => {
    const { auth } = await createTestUser({ role: 'Manager', branchIds: [allowed, other] });
    const response = await request(app).get('/branch-data').set(auth).set('x-branch-id', other).expect(200);
    expect(response.body.branchId).toBe(other);
  });

  it('rejects a branch outside UserBranch with 403', async () => {
    const { auth } = await createTestUser({ role: 'Manager', branchIds: [allowed] });
    const response = await request(app).get('/branch-data').set(auth).set('x-branch-id', other).expect(403);
    expect(response.body.error.code).toBe('BRANCH_FORBIDDEN');
  });

  it('rejects a branch of another company even when a UserBranch row points at it', async () => {
    // The user belongs to SCOPE CO (explicitly: inferring it from the branches is order-dependent).
    const { auth } = await createTestUser({ role: 'Manager', branchIds: [allowed, foreign], companyId });
    const response = await request(app).get('/branch-data').set(auth).set('x-branch-id', foreign).expect(403);
    expect(response.body.error.code).toBe('BRANCH_FORBIDDEN');
    await request(app).get('/branch-data').set(auth).set('x-branch-id', randomUUID()).expect(403);
  });

  it('rejects users with no branch and malformed branch ids', async () => {
    const none = await createTestUser({ role: 'Manager' });
    expect((await request(app).get('/branch-data').set(none.auth).expect(403)).body.error.code).toBe('BRANCH_REQUIRED');
    const some = await createTestUser({ role: 'Manager', branchIds: [allowed] });
    await request(app).get('/branch-data').set(some.auth).set('x-branch-id', 'not-a-uuid').expect(400);
  });

  it('stops honouring a branch as soon as the assignment is removed', async () => {
    const { user, auth } = await createTestUser({ role: 'Manager', branchIds: [allowed] });
    await request(app).get('/branch-data').set(auth).set('x-branch-id', allowed).expect(200);
    await prisma.userBranch.delete({ where: { userId_branchId: { userId: user.id, branchId: allowed } } });
    await request(app).get('/branch-data').set(auth).set('x-branch-id', allowed).expect(403);
  });
});
