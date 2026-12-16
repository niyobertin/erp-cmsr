import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saleClientErrorField, saleClientSchema } from '@cmsr/shared';
import { vsdcResultError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany } from '../../test/helpers.js';
import { resolveSaleClient } from './clientRules.js';

let company: Awaited<ReturnType<typeof createTestCompany>>;
const resolve = (input: Record<string, unknown>, companyId = company.company.id) => resolveSaleClient(prisma, saleClientSchema.parse(input), { companyId });

beforeAll(async () => {
  company = await createTestCompany('CLIENT RULES LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('resolveSaleClient (CMSR-39, T08)', () => {
  it('uses the saved customer and needs the purchase code when it has a TIN', async () => {
    const customer = await prisma.customer.create({
      data: { companyId: company.company.id, custNo: '000000001', tin: '107397100', name: 'ERIRWANDA', isBusiness: true, mobile: '0788000111' },
    });
    await expect(resolve({ customerId: customer.id })).rejects.toMatchObject({
      status: 400,
      code: 'PURCHASE_CODE_REQUIRED',
      details: { field: 'purchaseCode' },
    });
    await expect(resolve({ customerId: customer.id, purchaseCode: '12AB' })).rejects.toMatchObject({ code: 'PURCHASE_CODE_FORMAT' });
    expect(await resolve({ customerId: customer.id, purchaseCode: 'XY9876' })).toEqual({
      customerId: customer.id,
      custTin: '107397100',
      custNm: 'ERIRWANDA',
      custMobile: '0788000111',
      prcOrdCd: 'XY9876',
    });
  });

  it('refuses an unknown, foreign or deactivated customer', async () => {
    const other = await createTestCompany('OTHER CLIENT LTD');
    const foreign = await prisma.customer.create({ data: { companyId: other.company.id, custNo: '000000001', name: 'Foreign' } });
    await expect(resolve({ customerId: foreign.id })).rejects.toMatchObject({ status: 404, code: 'CUSTOMER_NOT_FOUND' });
    const inactive = await prisma.customer.create({ data: { companyId: company.company.id, custNo: '000000002', name: 'Gone', active: false } });
    await expect(resolve({ customerId: inactive.id })).rejects.toMatchObject({ status: 422, code: 'CUSTOMER_INACTIVE' });
  });

  it('requires the buyer mobile by default (RRA #35), and lets the company setting turn it off', async () => {
    const where = { companyId: company.company.id, key: 'requireClientMobile' };
    // createTestCompany stores "off" for the other tests; without a stored value the shipped default applies.
    expect(await resolve({})).toMatchObject({ custMobile: null });
    await prisma.appSetting.deleteMany({ where });
    await expect(resolve({})).rejects.toMatchObject({ code: 'MOBILE_REQUIRED', details: { field: 'custMobile' } });
    expect(await resolve({ custMobile: '0788123456' })).toMatchObject({ custMobile: '0788123456' });
    await prisma.appSetting.create({ data: { ...where, value: false } });
  });
});

describe('VSDC results 881–884 at signing', () => {
  it.each([
    ['881', 'PURCHASE_CODE_REQUIRED', 'purchaseCode', /purchase code is required/i],
    ['882', 'PURCHASE_CODE_INVALID', 'purchaseCode', /not valid/i],
    ['883', 'PURCHASE_CODE_USED', 'purchaseCode', /already been used/i],
    ['884', 'CUSTOMER_TIN_INVALID', 'custTin', /TIN is not valid/i],
  ])('%s → 422 %s on the %s field with a plain message', (code, errorCode, field, message) => {
    const error = vsdcResultError(code, 'VSDC text');
    expect(error.status).toBe(422);
    expect(error.code).toBe(errorCode);
    expect(error.message).toMatch(message);
    expect(saleClientErrorField({ code: error.code, details: error.details })).toBe(field);
  });
});
