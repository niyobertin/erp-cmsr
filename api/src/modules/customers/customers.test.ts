import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import {
  createPrismaOutboxDeps,
  processDeviceOutbox,
  registerOnDead,
  registerOnSent,
  unregisterOnDead,
  unregisterOnSent,
} from '../../lib/outbox/outbox.processor.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import {
  CUSTOMER_SOURCE_TYPE,
  SAVE_BRANCH_CUSTOMERS_PATH,
  markCustomerFailed,
  markCustomerSent,
  toSaveBranchCustomerPayload,
} from './customers.sync.js';
import { SELECT_CUSTOMER_PATH } from './taxpayers.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let cashier: Awaited<ReturnType<typeof createTestUser>>;

/** Spec sample (issue description, /branches/saveBrancheCustomers). */
const SPEC_SAMPLE = {
  tin: '999000099',
  bhfId: '00',
  custNo: '999991113',
  custTin: '107397100',
  custNm: 'ERIRWANDA',
  adrs: null,
  telNo: null,
  email: null,
  faxNo: null,
  useYn: 'Y',
  remark: null,
  regrNm: 'Admin',
  regrId: 'Admin',
  modrNm: 'Admin',
  modrId: 'Admin',
};

/** Taxpayers the fake VSDC knows (spec 3.3.2.3 response shape). Any other TIN answers 001. */
const TAXPAYERS: Record<string, Record<string, string>> = {
  '100600570': { tin: '100600570', taxprNm: 'SAMPLE TAXPAYER LTD', taxprSttsCd: 'A', prvncNm: 'KIGALI CITY', dstrtNm: 'GASABO', sctrNm: 'REMERA', locDesc: 'KG 11 Ave' },
  '107397100': { tin: '107397100', taxprNm: 'ERIRWANDA', taxprSttsCd: 'A', prvncNm: 'KIGALI CITY', dstrtNm: 'NYARUGENGE', sctrNm: 'NYARUGENGE', locDesc: 'KN 4 Ave' },
  '841562115': { tin: '841562115', taxprNm: 'TAXPAYER1', taxprSttsCd: 'A', prvncNm: 'KIGALI CITY', dstrtNm: 'KICUKIRO', sctrNm: 'KAGARAMA', locDesc: 'Kicukiro' },
  '100000003': { tin: '100000003', taxprNm: 'CLOSED BUSINESS LTD', taxprSttsCd: 'D', prvncNm: 'KIGALI CITY', dstrtNm: 'GASABO', sctrNm: 'KIMIRONKO', locDesc: 'KG 2 St' },
};
const UNKNOWN_TIN = '123456789';
const DISCARDED_TIN = '100000003';

const outboxDeps = () => createPrismaOutboxDeps(prisma, { timeoutMs: 2_000, maxAttempts: 2, notifyDead: async () => {} });
const rowsOf = (customerId: string) =>
  prisma.outbox.findMany({ where: { sourceType: CUSTOMER_SOURCE_TYPE, sourceId: customerId }, orderBy: { id: 'asc' } });

type Customer = { id: string; custNo: string; tin: string | null; syncStatus: string | null; priceGroup: number | null; active: boolean };

async function createCustomer(auth: Record<string, string>, body: Record<string, unknown>, status = 201) {
  const response = await request(app).post('/api/v1/customers').set(auth).send(body).expect(status);
  return response.body as Customer;
}

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'CUSTOMER TEST LTD');
  cashier = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.Cashier, branchIds: [setup.hq.id] });
  registerOnSent(CUSTOMER_SOURCE_TYPE, markCustomerSent);
  registerOnDead(CUSTOMER_SOURCE_TYPE, markCustomerFailed);
});
beforeEach(() => {
  vsdc.reply(SELECT_CUSTOMER_PATH, (body) => {
    const taxpayer = TAXPAYERS[String(body.custmTin)];
    return taxpayer ? vsdcOk({ custList: [taxpayer] }) : { resultCd: '001', resultMsg: 'There is no search result', resultDt: '20261201020000', data: null };
  });
  vsdc.reply(SAVE_BRANCH_CUSTOMERS_PATH, () => vsdcOk(null));
});
afterAll(async () => {
  unregisterOnSent(CUSTOMER_SOURCE_TYPE);
  unregisterOnDead(CUSTOMER_SOURCE_TYPE);
  await vsdc.close();
  await prisma.$disconnect();
});

describe('GET /rra/taxpayers/:tin (selectCustomer)', () => {
  it('returns an active taxpayer and sends the exact selectCustomer body', async () => {
    const response = await request(app).get('/api/v1/rra/taxpayers/100600570').set(cashier.auth).expect(200);
    expect(response.body).toEqual({
      tin: '100600570',
      name: 'SAMPLE TAXPAYER LTD',
      status: 'A',
      province: 'KIGALI CITY',
      district: 'GASABO',
      sector: 'REMERA',
      location: 'KG 11 Ave',
    });
    expect(vsdc.bodies(SELECT_CUSTOMER_PATH).at(-1)).toStrictEqual({ tin: setup.company.tin, bhfId: '00', custmTin: '100600570' });
  });

  it('answers 422 TAXPAYER_DISCARDED for status D, with the taxpayer in details', async () => {
    const response = await request(app).get(`/api/v1/rra/taxpayers/${DISCARDED_TIN}`).set(cashier.auth).expect(422);
    expect(response.body.error.code).toBe('TAXPAYER_DISCARDED');
    expect(response.body.error.details).toMatchObject({ field: 'tin', taxpayer: { name: 'CLOSED BUSINESS LTD', status: 'D' } });
  });

  it('answers 404 TAXPAYER_NOT_FOUND when RRA answers 001', async () => {
    const response = await request(app).get(`/api/v1/rra/taxpayers/${UNKNOWN_TIN}`).set(cashier.auth).expect(404);
    expect(response.body.error).toMatchObject({ code: 'TAXPAYER_NOT_FOUND', details: { field: 'tin' } });
  });

  it('maps other result codes and an unreachable VSDC', async () => {
    vsdc.reply(SELECT_CUSTOMER_PATH, () => vsdcOk(null, '884'));
    const invalid = await request(app).get('/api/v1/rra/taxpayers/100600570').set(cashier.auth);
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.details.rraResultCd).toBe('884');

    vsdc.down(SELECT_CUSTOMER_PATH);
    const down = await request(app).get('/api/v1/rra/taxpayers/100600570').set(cashier.auth).expect(503);
    expect(down.body.error.code).toBe('VSDC_UNAVAILABLE');
  });

  it('validates the TIN, needs an initialized device and the right permission', async () => {
    await request(app).get('/api/v1/rra/taxpayers/12345').set(cashier.auth).expect(400);
    const bare = await createTestCompany('NO DEVICE CUSTOMERS LTD');
    const noDevice = await request(app).get('/api/v1/rra/taxpayers/100600570').set(bare.admin.auth).expect(423);
    expect(noDevice.body.error.code).toBe('DEVICE_NOT_INITIALIZED');
    const accountant = await createTestUser({ companyId: setup.company.id, roleId: setup.roles.Accountant, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/rra/taxpayers/100600570').set(accountant.auth).expect(403);
  });
});

describe('customer validation (shared zod schema)', () => {
  it.each([
    ['a TIN that is not 9 digits', { name: 'X', tin: '12345678' }, 'tin'],
    ['a business customer without TIN', { name: 'X', isBusiness: true }, 'tin'],
    ['a mobile number not like 07XXXXXXXX', { name: 'X', mobile: '+250788123456' }, 'mobile'],
    ['price group 6', { name: 'X', priceGroup: 6 }, 'priceGroup'],
    ['a negative credit limit', { name: 'X', creditLimit: '-1' }, 'creditLimit'],
    ['negative payment terms', { name: 'X', paymentTermDays: -1 }, 'paymentTermDays'],
    ['no name', { name: ' ' }, 'name'],
  ])('rejects %s', async (_label, body, field) => {
    const response = await request(app).post('/api/v1/customers').set(cashier.auth).send(body).expect(400);
    expect(JSON.stringify(response.body.error.details)).toContain(field);
  });
});

describe('POST /customers', () => {
  it('stores a customer with a verified TIN, a 9-digit custNo and queues the RRA backup', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'CUSTNO LTD');
    const first = await createCustomer(company.admin.auth, { tin: '100600570', name: 'SAMPLE TAXPAYER LTD', isBusiness: true, priceGroup: 2, creditLimit: '500000', paymentTermDays: 30 });
    const second = await createCustomer(company.admin.auth, { name: 'Walk-in Jane', mobile: '0788123456' });
    expect(first).toMatchObject({ custNo: '000000001', tin: '100600570', isBusiness: true, priceGroup: 2, creditLimit: '500000.00', paymentTermDays: 30, syncStatus: 'PENDING' });
    expect(second).toMatchObject({ custNo: '000000002', tin: null, syncStatus: null });

    const [row] = await rowsOf(first.id);
    expect(row).toMatchObject({ endpoint: SAVE_BRANCH_CUSTOMERS_PATH, deviceId: company.device.id, status: 'PENDING' });
    expect(row!.payload).toMatchObject({ custNo: '000000001', custTin: '100600570', custNm: 'SAMPLE TAXPAYER LTD', useYn: 'Y' });
    // No TIN, nothing to back up (custTin is mandatory in the spec).
    expect(await rowsOf(second.id)).toHaveLength(0);

    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Customer', entityId: first.id, action: 'CREATE' } });
    expect(audit).not.toBeNull();
  });

  it('refuses a discarded or unknown TIN and stores nothing', async () => {
    const before = await prisma.customer.count({ where: { companyId: setup.company.id } });
    const discarded = await createCustomer(cashier.auth, { tin: DISCARDED_TIN, name: 'Closed' }, 422);
    expect(discarded).toMatchObject({ error: { code: 'TAXPAYER_DISCARDED' } });
    const unknown = await createCustomer(cashier.auth, { tin: UNKNOWN_TIN, name: 'Ghost' }, 404);
    expect(unknown).toMatchObject({ error: { code: 'TAXPAYER_NOT_FOUND' } });
    expect(await prisma.customer.count({ where: { companyId: setup.company.id } })).toBe(before);
  });

  it('allows one customer per TIN and company', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'DUP TIN LTD');
    await createCustomer(company.admin.auth, { tin: '841562115', name: 'TAXPAYER1' });
    const duplicate = await createCustomer(company.admin.auth, { tin: '841562115', name: 'Again' }, 409);
    expect(duplicate).toMatchObject({ error: { code: 'CUSTOMER_TIN_TAKEN' } });
    // Another company may have the same customer.
    const other = await createCompanyWithDevice(vsdc.url, 'OTHER DUP LTD');
    await createCustomer(other.admin.auth, { tin: '841562115', name: 'TAXPAYER1' });
  });
});

describe('backup to RRA (/branches/saveBrancheCustomers, T05)', () => {
  it('maps a customer to the spec sample JSON', () => {
    const payload = toSaveBranchCustomerPayload(
      { custNo: '999991113', tin: '107397100', name: 'ERIRWANDA', address: null, mobile: null, email: null, active: true },
      { username: 'Admin', fullName: 'Admin' },
    );
    expect({ tin: '999000099', bhfId: '00', ...payload }).toStrictEqual(SPEC_SAMPLE);
  });

  it('sends the queued customer with the device tin/bhfId and marks it SENT on 000', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'SYNC CUSTOMERS LTD');
    await prisma.user.update({ where: { id: company.admin.user.id }, data: { username: `adm-${company.company.tin}`, fullName: 'Admin' } });
    const customer = await createCustomer(company.admin.auth, { tin: '107397100', name: 'ERIRWANDA' });
    const result = await processDeviceOutbox(company.device.id, outboxDeps());
    expect(result.sent).toBe(1);
    expect(vsdc.bodies(SAVE_BRANCH_CUSTOMERS_PATH).at(-1)).toStrictEqual({
      ...SPEC_SAMPLE,
      tin: company.company.tin,
      custNo: customer.custNo,
      regrId: `adm-${company.company.tin}`,
      modrId: `adm-${company.company.tin}`,
    });
    const after = await request(app).get(`/api/v1/customers/${customer.id}`).set(company.admin.auth).expect(200);
    expect(after.body).toMatchObject({ syncStatus: 'SENT', syncError: null });
  });

  it('marks the customer FAILED when the VSDC refuses it for good', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'DEAD CUSTOMERS LTD');
    const customer = await createCustomer(company.admin.auth, { tin: '100600570', name: 'SAMPLE TAXPAYER LTD' });
    vsdc.reply(SAVE_BRANCH_CUSTOMERS_PATH, () => vsdcOk(null, '911'));
    await processDeviceOutbox(company.device.id, outboxDeps());
    const row = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(row.syncStatus).toBe('FAILED');
    expect(row.syncError).toContain('911');
  });

  it('stays PENDING without a device and is not queued', async () => {
    const bare = await createTestCompany('NO DEVICE SYNC LTD');
    await prisma.device.create({ data: { branchId: bare.hq.id, deviceSerial: `x-${bare.company.tin}`, vsdcBaseUrl: vsdc.url, initializedAt: new Date() } });
    const customer = await createCustomer(bare.admin.auth, { tin: '100600570', name: 'SAMPLE TAXPAYER LTD' });
    await prisma.device.updateMany({ where: { branchId: bare.hq.id }, data: { initializedAt: null } });
    expect(customer.syncStatus).toBe('PENDING');
    const edited = await request(app)
      .put(`/api/v1/customers/${customer.id}`)
      .set(bare.admin.auth)
      .send({ tin: '100600570', name: 'Renamed' })
      .expect(200);
    expect(edited.body.syncStatus).toBe('PENDING');
  });
});

describe('PUT /customers/:id and PATCH /customers/:id/active', () => {
  it('checks a changed TIN with RRA and queues the new state', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'EDIT CUSTOMERS LTD');
    const customer = await createCustomer(company.admin.auth, { name: 'Shop' });
    const refused = await request(app).put(`/api/v1/customers/${customer.id}`).set(company.admin.auth).send({ name: 'Shop', tin: DISCARDED_TIN }).expect(422);
    expect(refused.body.error.code).toBe('TAXPAYER_DISCARDED');

    const updated = await request(app)
      .put(`/api/v1/customers/${customer.id}`)
      .set(company.admin.auth)
      .send({ name: 'ERIRWANDA', tin: '107397100', custNo: customer.custNo, email: 'info@example.rw' })
      .expect(200);
    expect(updated.body).toMatchObject({ tin: '107397100', email: 'info@example.rw', syncStatus: 'PENDING' });
    const rows = await rowsOf(customer.id);
    expect(rows.map((row) => row.payload)).toEqual([expect.objectContaining({ custTin: '107397100', email: 'info@example.rw', useYn: 'Y' })]);
  });

  it('keeps custNo read-only', async () => {
    const customer = await createCustomer(cashier.auth, { name: 'Read only' });
    const response = await request(app).put(`/api/v1/customers/${customer.id}`).set(cashier.auth).send({ name: 'Read only', custNo: '999999999' }).expect(409);
    expect(response.body.error.code).toBe('CUSTOMER_NO_READ_ONLY');
  });

  it('sends the old TIN with useYn N when the TIN is removed', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'REMOVE TIN LTD');
    const customer = await createCustomer(company.admin.auth, { tin: '100600570', name: 'SAMPLE TAXPAYER LTD' });
    const updated = await request(app).put(`/api/v1/customers/${customer.id}`).set(company.admin.auth).send({ name: 'Now private' }).expect(200);
    expect(updated.body).toMatchObject({ tin: null, syncStatus: 'PENDING' });
    const rows = await rowsOf(customer.id);
    expect(rows.at(-1)!.payload).toMatchObject({ custTin: '100600570', custNm: 'Now private', useYn: 'N' });
    await processDeviceOutbox(company.device.id, outboxDeps());
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).syncStatus).toBeNull();
  });

  it('deactivates through settings.manage only and sends useYn N', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'ACTIVE CUSTOMERS LTD');
    const seller = await createTestUser({ companyId: company.company.id, roleId: company.roles.Cashier, branchIds: [company.hq.id] });
    const customer = await createCustomer(seller.auth, { tin: '841562115', name: 'TAXPAYER1' });
    await request(app).patch(`/api/v1/customers/${customer.id}/active`).set(seller.auth).send({ active: false }).expect(403);
    const response = await request(app).patch(`/api/v1/customers/${customer.id}/active`).set(company.admin.auth).send({ active: false }).expect(200);
    expect(response.body.active).toBe(false);
    expect((await rowsOf(customer.id)).at(-1)!.payload).toMatchObject({ useYn: 'N' });
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Customer', entityId: customer.id, reason: 'Deactivated' } });
    expect(audit).not.toBeNull();
  });
});

describe('GET /customers', () => {
  it('searches by name, TIN, mobile or custNo, filters business customers and isolates companies', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'SEARCH CUSTOMERS LTD');
    const business = await createCustomer(company.admin.auth, { tin: '107397100', name: 'ERIRWANDA', isBusiness: true });
    const person = await createCustomer(company.admin.auth, { name: 'Alice Uwase', mobile: '0788000111' });
    const list = (query: string) => request(app).get(`/api/v1/customers?${query}`).set(company.admin.auth).expect(200);

    expect((await list('q=uwase')).body.data.map((row: Customer) => row.id)).toEqual([person.id]);
    expect((await list('q=1073')).body.data.map((row: Customer) => row.id)).toEqual([business.id]);
    expect((await list('q=078800')).body.data.map((row: Customer) => row.id)).toEqual([person.id]);
    expect((await list(`q=${person.custNo}`)).body.data.map((row: Customer) => row.id)).toEqual([person.id]);
    const businesses = await list('isBusiness=true');
    expect(businesses.body).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(businesses.body.data[0].id).toBe(business.id);

    const stranger = await createTestCompany('STRANGER LTD');
    await request(app).get(`/api/v1/customers/${person.id}`).set(stranger.admin.auth).expect(404);
    expect((await request(app).get('/api/v1/customers').set(stranger.admin.auth).expect(200)).body.total).toBe(0);
  });
});

describe('GET /items/lookup?customerId= (price group from the customer)', () => {
  it('uses the customer price group over the explicit one', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'PRICE GROUP LTD');
    await prisma.item.create({
      data: {
        companyId: company.company.id,
        itemCd: 'RW2NTU0000001',
        itemClsCd: '5059690800',
        itemTyCd: 'SERVICE',
        name: 'Delivery',
        originCountry: 'RW',
        pkgUnitCd: 'NT',
        qtyUnitCd: 'U',
        taxTyCd: 'B',
        barcode: '6000000000001',
        defaultPrice: '1000',
        priceL2: '900',
        priceL3: '800',
      },
    });
    const vip = await createCustomer(company.admin.auth, { name: 'VIP', priceGroup: 3 });
    const plain = await createCustomer(company.admin.auth, { name: 'Plain' });
    const lookup = (query: string) => request(app).get(`/api/v1/items/lookup?barcode=6000000000001&${query}`).set(company.admin.auth);

    expect((await lookup(`customerId=${vip.id}&priceGroup=2`).expect(200)).body).toMatchObject({ price: '800.00', priceGroup: 3 });
    expect((await lookup(`customerId=${plain.id}&priceGroup=2`).expect(200)).body).toMatchObject({ price: '1000.00', priceGroup: null });
    expect((await lookup('priceGroup=2').expect(200)).body).toMatchObject({ price: '900.00', priceGroup: 2 });
    const stranger = await createCustomer(cashier.auth, { name: 'Other company' });
    const missing = await lookup(`customerId=${stranger.id}`).expect(404);
    expect(missing.body.error.code).toBe('CUSTOMER_NOT_FOUND');
  });
});
