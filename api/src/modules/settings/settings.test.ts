import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
let admin: Record<string, string>;
let companyId: string;

beforeAll(async () => {
  const setup = await createTestCompany('SETTINGS TEST LTD');
  admin = setup.admin.auth;
  companyId = setup.company.id;
});
afterAll(() => prisma.$disconnect());

describe('settings', () => {
  it('returns every known key with defaults', async () => {
    const response = await request(app).get('/api/v1/settings').set(admin).expect(200);
    expect(Object.keys(response.body.data).sort()).toEqual(['defaultWarehouseId', 'maxLineDiscountPct', 'receiptWidth', 'requireMobileWithoutTin', 'softwareVersion']);
    // CMSR-39 / CMSR-50 defaults: walk-ins need no mobile, no discount without manager permission.
    expect(response.body.data).toMatchObject({ requireMobileWithoutTin: false, maxLineDiscountPct: 0 });
  });

  it('changes a setting with a reason and records SETTING_CHANGE', async () => {
    const saved = await request(app).put('/api/v1/settings/receiptWidth').set(admin).send({ value: 58, reason: 'New 58 mm printers' }).expect(200);
    expect(saved.body).toEqual({ key: 'receiptWidth', value: 58 });
    expect((await request(app).get('/api/v1/settings').set(admin)).body.data.receiptWidth).toBe(58);

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'AppSetting', entityId: 'receiptWidth', reason: 'New 58 mm printers' },
      orderBy: { id: 'desc' },
    });
    expect(log).toMatchObject({ action: 'SETTING_CHANGE', reason: 'New 58 mm printers', after: { value: 58 } });
    await request(app).put('/api/v1/settings/receiptWidth').set(admin).send({ value: 80, reason: 'Back to 80 mm' }).expect(200);
  });

  it('rejects a missing reason, an invalid value and an unknown key', async () => {
    const noReason = await request(app).put('/api/v1/settings/receiptWidth').set(admin).send({ value: 80 }).expect(400);
    expect(noReason.body.error.details.fieldErrors.reason).toBeDefined();
    const badValue = await request(app).put('/api/v1/settings/receiptWidth').set(admin).send({ value: 72, reason: 'Testing' }).expect(400);
    expect(badValue.body.error.code).toBe('VALIDATION_ERROR');
    await request(app).put('/api/v1/settings/unknownKey').set(admin).send({ value: 1, reason: 'Testing' }).expect(400);
  });

  it('is read-only for the Auditor and closed to the Cashier', async () => {
    const auditor = await createTestUser({ role: 'Auditor', companyId });
    await request(app).get('/api/v1/settings').set(auditor.auth).expect(200);
    await request(app).put('/api/v1/settings/receiptWidth').set(auditor.auth).send({ value: 80, reason: 'Testing' }).expect(403);
    const cashier = await createTestUser({ role: 'Cashier' });
    await request(app).get('/api/v1/settings').set(cashier.auth).expect(403);
  });
});

describe('tax rates and version', () => {
  it('lists the seeded tax types with 2-decimal string rates', async () => {
    const response = await request(app).get('/api/v1/tax-rates').set(admin).expect(200);
    expect(response.body.data.map((rate: { code: string; rate: string }) => [rate.code, rate.rate])).toEqual([
      ['A', '0.00'],
      ['B', '18.00'],
      ['C', '0.00'],
      ['D', '0.00'],
    ]);
  });

  it('shows the CIS name and version to any role', async () => {
    const cashier = await createTestUser({ role: 'Cashier' });
    const response = await request(app).get('/api/v1/version').set(cashier.auth).expect(200);
    expect(response.body).toMatchObject({ cisName: 'ERP-CMSR', cisVersion: '1.0.0', softwareVersion: expect.any(String) });
  });
});
