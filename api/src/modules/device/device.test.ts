import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestUser } from '../../test/helpers.js';

const app = createApp();
let admin: Record<string, string>;

/* A fake VSDC: records each request and answers with whatever the test sets. */
const vsdcRequests: unknown[] = [];
let vsdcReply: (body: { tin: string; bhfId: string }) => unknown = () => ({});
let vsdc: Server;
let vsdcUrl: string;

const initOk = (body: { tin: string; bhfId: string }) => ({
  resultCd: '000',
  resultMsg: 'It is succeeded',
  resultDt: '20261130101912',
  data: {
    info: {
      tin: body.tin,
      taxprNm: 'TEST VSDC',
      bhfId: body.bhfId,
      prvncNm: 'KIGALI CITY',
      dstrtNm: 'GASABO',
      sctrNm: 'JALI',
      locDesc: 'KN 5 St.',
      mgrNm: 'Minsoo',
      dvcId: '9990000997006310',
      sdcId: 'SDC001000001',
      mrcNo: 'WIS00001234',
      intrlKey: 'SECRET-INTERNAL',
      signKey: 'SECRET-SIGN',
      cmcKey: 'SECRET-CMC',
      lastSaleInvcNo: 12,
      lastPchsInvcNo: 3,
      lastSaleRcptNo: 9,
    },
  },
});

beforeAll(async () => {
  admin = (await createTestUser({ role: 'Admin' })).auth;
  const fake = express();
  fake.use(express.json());
  fake.post('/initializer/selectInitInfo', (req, res) => {
    vsdcRequests.push(req.body);
    res.json(vsdcReply(req.body));
  });
  vsdc = fake.listen(0);
  vsdcUrl = `http://127.0.0.1:${(vsdc.address() as AddressInfo).port}`;
});
afterAll(async () => {
  vsdc.close();
  await prisma.$disconnect();
});
beforeEach(() => {
  vsdcRequests.length = 0;
  vsdcReply = initOk;
});

/** Each company has its own Admin (a user belongs to one company); `admin` is the latest company's. */
async function branchWithCompany() {
  admin = (await createTestUser({ role: 'Admin' })).auth;
  const tin = String(Math.floor(100_000_000 + Math.random() * 899_999_999));
  const company = await request(app)
    .post('/api/v1/companies')
    .set(admin)
    .send({ tin, legalName: 'KIGALI MART LTD', tradeName: 'Kigali Mart', addressLine1: 'A', addressLine2: 'B', addressLine3: 'C' })
    .expect(201);
  const branch = await request(app).post(`/api/v1/companies/${company.body.id}/branches`).set(admin).send({ bhfId: '00', name: 'HQ' }).expect(201);
  return { tin, companyId: company.body.id as string, branchId: branch.body.id as string };
}

async function newDevice(serial = `dvc-${Math.random().toString(36).slice(2, 8)}`, baseUrl = vsdcUrl) {
  const { tin, companyId, branchId } = await branchWithCompany();
  const device = await request(app)
    .post(`/api/v1/branches/${branchId}/devices`)
    .set(admin)
    .send({ deviceSerial: serial, vsdcBaseUrl: baseUrl })
    .expect(201);
  return { tin, companyId, branchId, serial, device: device.body as { id: string } };
}

describe('devices', () => {
  it('registers devices per branch with a unique serial', async () => {
    const { branchId, serial, device } = await newDevice();
    expect(device).toMatchObject({ deviceSerial: serial, environment: 'TEST', initialized: false, sdcId: null, bhfId: '00' });

    const duplicate = await request(app).post(`/api/v1/branches/${branchId}/devices`).set(admin).send({ deviceSerial: serial, vsdcBaseUrl: vsdcUrl }).expect(409);
    expect(duplicate.body.error.code).toBe('DEVICE_SERIAL_TAKEN');
    await request(app).post(`/api/v1/branches/${branchId}/devices`).set(admin).send({ deviceSerial: 'x', vsdcBaseUrl: 'not a url' }).expect(400);

    const list = await request(app).get(`/api/v1/branches/${branchId}/devices`).set(admin).expect(200);
    expect(list.body.data).toHaveLength(1);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Device', entityId: device.id } });
    expect(audit.action).toBe('CREATE');
  });

  it('initializes with the exact VSDC request, stores identifiers but never the keys', async () => {
    const { tin, branchId, serial, device } = await newDevice();
    const result = await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(200);

    expect(vsdcRequests).toEqual([{ tin, bhfId: '00', dvcSrlNo: serial }]);
    expect(result.body).toMatchObject({
      initialized: true,
      dvcId: '9990000997006310',
      sdcId: 'SDC001000001',
      mrcNo: 'WIS00001234',
      lastSaleInvcNo: 12,
      lastPchsInvcNo: 3,
      lastSaleRcptNo: 9,
    });
    expect(JSON.stringify(result.body)).not.toContain('SECRET');

    // Empty branch details are filled from RRA.
    const branch = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
    expect(branch).toMatchObject({ province: 'KIGALI CITY', district: 'GASABO', sector: 'JALI', location: 'KN 5 St.', managerName: 'Minsoo' });

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Device', entityId: device.id, action: 'UPDATE' } });
    expect(JSON.stringify({ before: audit.before, after: audit.after })).not.toContain('SECRET');

    const again = await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(409);
    expect(again.body.error.code).toBe('DEVICE_ALREADY_INITIALIZED');
    expect(vsdcRequests).toHaveLength(1);
  });

  it.each([
    ['901', 422, 'DEVICE_NOT_VALID'],
    ['902', 409, 'DEVICE_ALREADY_INSTALLED'],
    ['999', 502, 'VSDC_ERROR'],
  ])('maps RRA result %s to %i %s and stores nothing', async (resultCd, status, code) => {
    vsdcReply = () => ({ resultCd, resultMsg: `RRA says ${resultCd}`, resultDt: '20261130101912', data: null });
    const { device } = await newDevice();
    const response = await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(status);
    expect(response.body.error).toMatchObject({ code, details: { rraResultCd: resultCd, rraResultMsg: `RRA says ${resultCd}` } });
    expect((await prisma.device.findUniqueOrThrow({ where: { id: device.id } })).initializedAt).toBeNull();
  });

  it('edits the VSDC address any time, but the serial and environment only before initialization', async () => {
    const { device, branchId } = await newDevice();
    const moved = await request(app).put(`/api/v1/devices/${device.id}`).set(admin).send({ vsdcBaseUrl: `${vsdcUrl}/moved`, environment: 'PRODUCTION', deviceSerial: 'renamed-1' }).expect(200);
    expect(moved.body).toMatchObject({ vsdcBaseUrl: `${vsdcUrl}/moved`, environment: 'PRODUCTION', deviceSerial: 'renamed-1' });
    await request(app).put(`/api/v1/devices/${device.id}`).set(admin).send({}).expect(400);
    await request(app).put(`/api/v1/devices/${device.id}`).set(admin).send({ vsdcBaseUrl: vsdcUrl }).expect(200);
    await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(200);
    const address = await request(app).put(`/api/v1/devices/${device.id}`).set(admin).send({ vsdcBaseUrl: `${vsdcUrl}/again` }).expect(200);
    expect(address.body.vsdcBaseUrl).toBe(`${vsdcUrl}/again`);
    const identity = await request(app).put(`/api/v1/devices/${device.id}`).set(admin).send({ deviceSerial: 'other' }).expect(409);
    expect(identity.body.error.code).toBe('DEVICE_ALREADY_INITIALIZED');
    expect(await prisma.auditLog.count({ where: { entity: 'Device', entityId: device.id, action: 'UPDATE' } })).toBeGreaterThanOrEqual(3);
    expect(branchId).toBeTruthy();
  });

  it('will not initialize a company that has no TIN yet', async () => {
    admin = (await createTestUser({ role: 'Admin' })).auth;
    const company = await request(app).post('/api/v1/companies').set(admin).send({ tin: '', legalName: 'NO TIN LTD', tradeName: 'No Tin', addressLine1: 'A' }).expect(201);
    const branch = await request(app).post(`/api/v1/companies/${company.body.id}/branches`).set(admin).send({ bhfId: '00', name: 'HQ' }).expect(201);
    const device = await request(app).post(`/api/v1/branches/${branch.body.id}/devices`).set(admin).send({ deviceSerial: 'no-tin-1', vsdcBaseUrl: vsdcUrl }).expect(201);
    const refused = await request(app).post(`/api/v1/devices/${device.body.id}/initialize`).set(admin).expect(422);
    expect(refused.body.error.code).toBe('TIN_REQUIRED');
    expect(vsdcRequests).toHaveLength(0);
  });

  it('rejects a VSDC registered for another TIN', async () => {
    vsdcReply = (body) => initOk({ ...body, tin: '999999999' });
    const { device } = await newDevice();
    const response = await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(422);
    expect(response.body.error.code).toBe('VSDC_TIN_MISMATCH');
  });

  it('answers 503 when the VSDC cannot be reached', async () => {
    const { device } = await newDevice(undefined, 'http://127.0.0.1:1');
    const response = await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(admin).expect(503);
    expect(response.body.error.code).toBe('VSDC_UNAVAILABLE');
  });

  it('needs settings.manage to initialize; the Auditor can only read', async () => {
    const { device, companyId } = await newDevice();
    const auditor = await createTestUser({ role: 'Auditor', companyId });
    await request(app).get(`/api/v1/devices/${device.id}`).set(auditor.auth).expect(200);
    await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(auditor.auth).expect(403);
    const manager = await createTestUser({ role: 'Manager', companyId });
    await request(app).post(`/api/v1/devices/${device.id}/initialize`).set(manager.auth).expect(403);
    expect(vsdcRequests).toHaveLength(0);
  });
});
