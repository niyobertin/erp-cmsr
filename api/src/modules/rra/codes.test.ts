import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CODE_CLASSES, INITIAL_LAST_REQ_DT } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { assertValid } from './codes.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;

/** The spec v1.0.5 sample (class 04, with the " D" padding RRA sends) plus a packaging-unit class. */
const codesResponse = vsdcOk({
  clsList: [
    {
      cdCls: '04',
      cdClsNm: 'Tax Type',
      cdClsDesc: null,
      useYn: 'Y',
      userDfnNm1: 'Tax Rate',
      userDfnNm2: null,
      userDfnNm3: null,
      dtlList: [
        {
          cd: 'A',
          cdNm: 'A-EX',
          cdDesc: '...',
          useYn: 'Y',
          srtOrd: 1,
          userDfnCd1: '0',
          userDfnCd2: null,
          userDfnCd3: null,
        },
        {
          cd: 'B',
          cdNm: 'B-18.00%',
          cdDesc: 'B-18.00%',
          useYn: 'Y',
          srtOrd: 2,
          userDfnCd1: '18',
          userDfnCd2: null,
          userDfnCd3: null,
        },
        {
          cd: 'C',
          cdNm: 'C',
          cdDesc: 'C',
          useYn: 'Y',
          srtOrd: 3,
          userDfnCd1: '0',
          userDfnCd2: null,
          userDfnCd3: null,
        },
        {
          cd: ' D',
          cdNm: 'D',
          cdDesc: 'D',
          useYn: 'Y',
          srtOrd: 4,
          userDfnCd1: '0',
          userDfnCd2: null,
          userDfnCd3: null,
        },
      ],
    },
    {
      cdCls: '17',
      cdClsNm: 'Packing Unit',
      useYn: 'Y',
      dtlList: [
        { cd: 'BX', cdNm: 'Box', srtOrd: 2, useYn: 'Y' },
        { cd: 'AM', cdNm: 'Ampoule', srtOrd: 1, useYn: 'Y' },
        { cd: 'ZZ', cdNm: 'Retired unit', srtOrd: 3, useYn: 'N' },
      ],
    },
  ],
});

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'CODES SYNC LTD');
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});
beforeEach(() => {
  vsdc.requests.length = 0;
});

describe('POST /rra/sync/codes (CMSR-25)', () => {
  it('sends lastReqDt, saves the codes, sets TaxRate from class 04 and advances lastReqDt', async () => {
    await prisma.syncState.deleteMany({ where: { kind: 'codes' } });
    vsdc.reply('/code/selectCodes', () => codesResponse);

    const response = await request(app)
      .post('/api/v1/rra/sync/codes')
      .set(setup.admin.auth)
      .expect(200);

    expect(vsdc.bodies('/code/selectCodes')).toEqual([
      { tin: setup.company.tin, bhfId: '00', lastReqDt: INITIAL_LAST_REQ_DT },
    ]);
    expect(response.body).toMatchObject({
      kind: 'codes',
      resultCd: '000',
      upserted: 9,
      taxRatesUpdated: 4,
    });
    expect(response.body.lastReqDt).toMatch(/^\d{14}$/);

    const taxB = await prisma.taxRate.findUniqueOrThrow({ where: { code: 'B' } });
    expect({ rate: taxB.rate.toFixed(2), source: taxB.source, name: taxB.name }).toEqual({
      rate: '18.00',
      source: 'RRA',
      name: 'B-18.00%',
    });
    expect(await prisma.taxRate.findUnique({ where: { code: 'D' } })).toMatchObject({
      source: 'RRA',
    });
    expect(
      await prisma.code.findUnique({ where: { cls_cd: { cls: '04', cd: 'D' } } }),
    ).toMatchObject({ userDfnCd1: '0' });

    const state = await prisma.syncState.findUniqueOrThrow({ where: { kind: 'codes' } });
    expect(state).toMatchObject({ lastReqDt: response.body.lastReqDt, lastResultCd: '000' });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'SyncState', entityId: 'codes' },
      orderBy: { id: 'desc' },
    });
    expect(log).toMatchObject({
      action: 'UPDATE',
      userId: setup.admin.user.id,
      before: { lastReqDt: INITIAL_LAST_REQ_DT },
    });
  });

  it('uses the stored lastReqDt next time; 001 still advances it', async () => {
    await prisma.syncState.update({
      where: { kind: 'codes' },
      data: { lastReqDt: '20261130000000' },
    });
    vsdc.reply('/code/selectCodes', () => vsdcOk(null, '001'));
    const response = await request(app)
      .post('/api/v1/rra/sync/codes')
      .set(setup.admin.auth)
      .expect(200);
    expect(vsdc.bodies('/code/selectCodes')[0]).toMatchObject({ lastReqDt: '20261130000000' });
    expect(response.body).toMatchObject({ resultCd: '001', upserted: 0 });
    expect(
      (await prisma.syncState.findUniqueOrThrow({ where: { kind: 'codes' } })).lastReqDt,
    ).not.toBe('20261130000000');
  });

  it('keeps lastReqDt on any other result code and answers the mapped error', async () => {
    await prisma.syncState.update({
      where: { kind: 'codes' },
      data: { lastReqDt: '20261130000000' },
    });
    vsdc.reply('/code/selectCodes', () => ({
      resultCd: '999',
      resultMsg: 'There is an unknown error',
      resultDt: '',
      data: null,
    }));
    const response = await request(app)
      .post('/api/v1/rra/sync/codes')
      .set(setup.admin.auth)
      .expect(502);
    expect(response.body.error).toMatchObject({
      code: 'VSDC_UNKNOWN_ERROR',
      details: { rraResultCd: '999' },
    });
    expect(await prisma.syncState.findUniqueOrThrow({ where: { kind: 'codes' } })).toMatchObject({
      lastReqDt: '20261130000000',
      lastResultCd: '999',
    });
  });

  it('answers 503 when the VSDC does not answer, and 423 without an initialized device', async () => {
    vsdc.down('/code/selectCodes');
    await request(app).post('/api/v1/rra/sync/codes').set(setup.admin.auth).expect(503);
    const other = await createTestCompany('NO DEVICE LTD');
    const response = await request(app)
      .post('/api/v1/rra/sync/codes')
      .set(other.admin.auth)
      .expect(423);
    expect(response.body.error.code).toBe('DEVICE_NOT_INITIALIZED');
  });

  it('is limited to settings.manage', async () => {
    const cashier = await createTestUser({
      role: 'Cashier',
      companyId: setup.company.id,
      branchIds: [setup.hq.id],
    });
    await request(app).post('/api/v1/rra/sync/codes').set(cashier.auth).expect(403);
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id });
    await request(app).post('/api/v1/rra/sync/codes').set(auditor.auth).expect(403);
    await request(app).get('/api/v1/rra/sync').set(auditor.auth).expect(200);
  });
});

describe('GET /rra/codes', () => {
  it('lists active codes in RRA order to any role, cached for 10 minutes', async () => {
    const cashier = await createTestUser({
      role: 'Cashier',
      companyId: setup.company.id,
      branchIds: [setup.hq.id],
    });
    const response = await request(app)
      .get(`/api/v1/rra/codes?cls=${CODE_CLASSES.PACKAGING_UNIT}`)
      .set(cashier.auth)
      .expect(200);
    expect(response.headers['cache-control']).toBe('private, max-age=600');
    // Codes are a global table: other modules' tests add codes of their own (e.g. items seeds NT), so
    // only the codes this file synced are compared.
    const synced = (rows: { cd: string }[]) =>
      rows.map((code) => code.cd).filter((cd) => ['AM', 'BX', 'ZZ'].includes(cd));
    expect(synced(response.body.data)).toEqual(['AM', 'BX']);
    const all = await request(app)
      .get('/api/v1/rra/codes?cls=17&includeInactive=true')
      .set(cashier.auth)
      .expect(200);
    expect(synced(all.body.data)).toEqual(['AM', 'BX', 'ZZ']);
  });

  it('rejects a missing or malformed class and an anonymous caller', async () => {
    await request(app).get('/api/v1/rra/codes').set(setup.admin.auth).expect(400);
    await request(app).get("/api/v1/rra/codes?cls=1';--").set(setup.admin.auth).expect(400);
    await request(app).get('/api/v1/rra/codes?cls=04').expect(401);
  });

  it('lists the synced classes and sync states for the RRA data page', async () => {
    const classes = await request(app)
      .get('/api/v1/rra/code-classes')
      .set(setup.admin.auth)
      .expect(200);
    const packaging = classes.body.data.find((row: { cls: string }) => row.cls === '17');
    expect(packaging.codeCount).toBeGreaterThanOrEqual(3); // other test files may add class 17 codes
    const states = await request(app).get('/api/v1/rra/sync').set(setup.admin.auth).expect(200);
    expect(states.body.data.map((state: { kind: string }) => state.kind)).toEqual([
      'codes',
      'itemClasses',
    ]);
  });
});

describe('CodesService.assertValid', () => {
  it('accepts an active code and rejects inactive or unknown codes with 422 RRA_CODE_INVALID', async () => {
    await expect(assertValid('17', 'BX')).resolves.toMatchObject({ cd: 'BX', name: 'Box' });
    await expect(assertValid('17', 'ZZ', 'pkgUnitCd')).rejects.toMatchObject({
      status: 422,
      code: 'RRA_CODE_INVALID',
      details: { field: 'pkgUnitCd' },
    });
    await expect(assertValid('17', 'NOPE')).rejects.toMatchObject({ code: 'RRA_CODE_INVALID' });
    await expect(assertValid('17', undefined)).rejects.toMatchObject({ code: 'RRA_CODE_INVALID' });
  });
});
