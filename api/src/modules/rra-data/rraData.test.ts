import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_LAST_REQ_DT, companySyncKey, type NoticeNewEvent } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { VsdcClient } from '../../lib/vsdc/client.js';
import { syncNotices } from './rraData.sync.js';

/**
 * CMSR-27 / RRA #65 / test T28: RRA notices inbox and branch list sync, against an in-process fake VSDC.
 */
const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;

/** The spec v1.0.5 sample notice. */
const sampleNotice = { noticeNo: 42, title: 'Notice Test', cont: 'Notice body', dtlUrl: 'http://rra.gov.rw/notice/42', regrNm: 'Administrator', regDt: '20200218191141' };

const branchRow = (tin: string, overrides: Record<string, unknown> = {}) => ({
  tin,
  bhfId: '01',
  bhfNm: 'Branch01',
  bhfSttsCd: '01',
  prvncNm: 'KIGALI CITY',
  dstrtNm: 'KICUKIRO',
  sctrNm: 'KAGARAMA',
  locDesc: 'KK 15 Rd',
  mgrNm: 'Manager One',
  mgrTelNo: '0788000001',
  mgrEmail: 'branch01@example.rw',
  hqYn: 'N',
  ...overrides,
});

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'NOTICES SYNC LTD');
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});
beforeEach(() => {
  vsdc.requests.length = 0;
});

describe('POST /rra/sync/notices (T28)', () => {
  it('sends the company lastReqDt, stores the mock notice and shows it unread in the inbox', async () => {
    vsdc.reply('/notices/selectNotices', () => vsdcOk({ noticeList: [sampleNotice] }));

    const response = await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(200);

    expect(vsdc.bodies('/notices/selectNotices')).toEqual([{ tin: setup.company.tin!, bhfId: '00', lastReqDt: INITIAL_LAST_REQ_DT }]);
    expect(response.body).toMatchObject({ kind: 'notices', resultCd: '000', upserted: 1, created: 1 });

    const cashier = await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] });
    const inbox = await request(app).get('/api/v1/rra/notices').set(cashier.auth).expect(200);
    expect(inbox.body).toMatchObject({ total: 1, unread: 1, page: 1 });
    expect(inbox.body.data[0]).toEqual({
      noticeNo: 42,
      title: 'Notice Test',
      content: 'Notice body',
      detailUrl: 'http://rra.gov.rw/notice/42',
      registrarName: 'Administrator',
      // 2020-02-18 19:11:41 in Kigali (UTC+2).
      registeredAt: '2020-02-18T17:11:41.000Z',
      readAt: null,
    });
    const count = await request(app).get('/api/v1/rra/notices/unread-count').set(cashier.auth).expect(200);
    expect(count.body).toEqual({ unread: 1 });

    const state = await prisma.syncState.findUniqueOrThrow({ where: { kind: companySyncKey('notices', setup.company.id) } });
    expect(state).toMatchObject({ lastReqDt: response.body.lastReqDt, lastResultCd: '000' });
  });

  it('unread count decreases after read; reading again keeps the first readAt', async () => {
    vsdc.reply('/notices/selectNotices', () => vsdcOk({ noticeList: [{ ...sampleNotice, noticeNo: 43, title: 'Second notice', regDt: '20261130080000' }] }));
    await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(200);
    expect((await request(app).get('/api/v1/rra/notices/unread-count').set(setup.admin.auth)).body).toEqual({ unread: 2 });

    const read = await request(app).post('/api/v1/rra/notices/42/read').set(setup.admin.auth).expect(200);
    expect(read.body.readAt).toEqual(expect.any(String));
    expect((await request(app).get('/api/v1/rra/notices/unread-count').set(setup.admin.auth)).body).toEqual({ unread: 1 });
    const again = await request(app).post('/api/v1/rra/notices/42/read').set(setup.admin.auth).expect(200);
    expect(again.body.readAt).toBe(read.body.readAt);

    const unreadOnly = await request(app).get('/api/v1/rra/notices?unread=true').set(setup.admin.auth).expect(200);
    expect(unreadOnly.body.data.map((notice: { noticeNo: number }) => notice.noticeNo)).toEqual([43]);
    const all = await request(app).get('/api/v1/rra/notices').set(setup.admin.auth).expect(200);
    expect(all.body.data.map((notice: { noticeNo: number }) => notice.noticeNo)).toEqual([43, 42]);

    const logs = await prisma.auditLog.count({ where: { entity: 'Notice', action: 'UPDATE', userId: setup.admin.user.id } });
    expect(logs).toBe(1);
  });

  it('a notice RRA sends again is updated, keeps its readAt and is not new again', async () => {
    const events: NoticeNewEvent[] = [];
    vsdc.reply('/notices/selectNotices', () => vsdcOk({ noticeList: [{ ...sampleNotice, title: 'Notice Test (edited)' }, { ...sampleNotice, noticeNo: 44, regDt: '20261130090000' }] }));
    const client = new VsdcClient({ baseUrl: vsdc.url, tin: setup.company.tin!, bhfId: '00', timeoutMs: 5_000, retries: 0 });
    const result = await syncNotices(prisma, client, { companyId: setup.company.id, onNewNotice: (event) => void events.push(event) });

    expect(result).toMatchObject({ upserted: 2, created: 1 });
    expect(events).toEqual([{ companyId: setup.company.id, noticeNo: 44, title: 'Notice Test', registeredAt: '2026-11-30T07:00:00.000Z' }]);
    const notice = await prisma.notice.findUniqueOrThrow({ where: { companyId_noticeNo: { companyId: setup.company.id, noticeNo: 42 } } });
    expect(notice.title).toBe('Notice Test (edited)');
    expect(notice.readAt).not.toBeNull();
  });

  it('skips malformed rows, keeps lastReqDt on a refusal and answers 001 with nothing new', async () => {
    const key = companySyncKey('notices', setup.company.id);
    vsdc.reply('/notices/selectNotices', () => vsdcOk({ noticeList: [{ noticeNo: 50, title: 'Bad date', regDt: '2026' }, { title: 'No number' }] }));
    const skipped = await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(200);
    expect(skipped.body).toMatchObject({ upserted: 0, created: 0 });

    await prisma.syncState.update({ where: { kind: key }, data: { lastReqDt: '20261130000000' } });
    vsdc.reply('/notices/selectNotices', () => ({ resultCd: '999', resultMsg: 'There is an unknown error', resultDt: '', data: null }));
    await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(502);
    expect(await prisma.syncState.findUniqueOrThrow({ where: { kind: key } })).toMatchObject({ lastReqDt: '20261130000000', lastResultCd: '999' });

    vsdc.reply('/notices/selectNotices', () => vsdcOk(null, '001'));
    const none = await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(200);
    expect(vsdc.bodies('/notices/selectNotices').at(-1)).toMatchObject({ lastReqDt: '20261130000000' });
    expect(none.body).toMatchObject({ resultCd: '001', created: 0 });
  });

  it("keeps companies apart: another company sees none of these notices and cannot mark them read", async () => {
    const other = await createTestCompany('OTHER NOTICES LTD');
    const inbox = await request(app).get('/api/v1/rra/notices').set(other.admin.auth).expect(200);
    expect(inbox.body).toMatchObject({ total: 0, unread: 0 });
    await request(app).post('/api/v1/rra/notices/43/read').set(other.admin.auth).expect(404);
    expect((await request(app).get('/api/v1/rra/notices/unread-count').set(setup.admin.auth)).body.unread).toBeGreaterThan(0);
  });

  it('limits the sync to settings.manage; any role reads; auditors cannot mark read; 423 without a device', async () => {
    const cashier = await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).post('/api/v1/rra/sync/notices').set(cashier.auth).expect(403);
    await request(app).post('/api/v1/rra/sync/branches').set(cashier.auth).expect(403);
    await request(app).post('/api/v1/rra/notices/43/read').set(cashier.auth).expect(200);
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id });
    await request(app).get('/api/v1/rra/notices').set(auditor.auth).expect(200);
    await request(app).post('/api/v1/rra/notices/44/read').set(auditor.auth).expect(403);
    await request(app).get('/api/v1/rra/notices').expect(401);
    await request(app).post('/api/v1/rra/notices/abc/read').set(setup.admin.auth).expect(400);

    const noDevice = await createTestCompany('NO DEVICE NOTICES LTD');
    const response = await request(app).post('/api/v1/rra/sync/notices').set(noDevice.admin.auth).expect(423);
    expect(response.body.error.code).toBe('DEVICE_NOT_INITIALIZED');
    vsdc.down('/notices/selectNotices');
    await request(app).post('/api/v1/rra/sync/notices').set(setup.admin.auth).expect(503);
  });
});

describe('POST /rra/sync/branches (T28)', () => {
  it('upserts branches by bhfId so the local list matches RRA, and is idempotent', async () => {
    const tin = setup.company.tin!;
    vsdc.reply('/branches/selectBranches', () =>
      vsdcOk({ bhfList: [branchRow(tin, { bhfId: '00', bhfNm: 'Head office', hqYn: 'Y', mgrEmail: null }), branchRow(tin)] }),
    );

    const first = await request(app).post('/api/v1/rra/sync/branches').set(setup.admin.auth).expect(200);
    expect(vsdc.bodies('/branches/selectBranches')[0]).toEqual({ tin, bhfId: '00', lastReqDt: INITIAL_LAST_REQ_DT });
    expect(first.body).toMatchObject({ kind: 'branches', resultCd: '000', upserted: 2, created: 1, mismatches: 0 });

    // Same answer again (e.g. lastReqDt reset): no new rows, same data.
    await prisma.syncState.update({ where: { kind: companySyncKey('branches', setup.company.id) }, data: { lastReqDt: INITIAL_LAST_REQ_DT } });
    const second = await request(app).post('/api/v1/rra/sync/branches').set(setup.admin.auth).expect(200);
    expect(second.body).toMatchObject({ upserted: 2, created: 0, mismatches: 0 });

    const branches = await prisma.branch.findMany({ where: { companyId: setup.company.id }, orderBy: { bhfId: 'asc' } });
    expect(branches).toHaveLength(2);
    expect(branches[0]).toMatchObject({ bhfId: '00', name: 'Head office', isHq: true, rraStatusCode: '01', rraMismatch: false });
    expect(branches[1]).toMatchObject({
      bhfId: '01',
      name: 'Branch01',
      isHq: false,
      active: true,
      province: 'KIGALI CITY',
      district: 'KICUKIRO',
      sector: 'KAGARAMA',
      location: 'KK 15 Rd',
      managerName: 'Manager One',
      managerTel: '0788000001',
      managerEmail: 'branch01@example.rw',
      rraMismatch: false,
    });
    expect(branches[1]!.rraSyncedAt).not.toBeNull();

    const list = await request(app).get(`/api/v1/companies/${setup.company.id}/branches`).set(setup.admin.auth).expect(200);
    expect(list.body.data.map((branch: { bhfId: string; rraMismatch: boolean }) => [branch.bhfId, branch.rraMismatch])).toEqual([
      ['00', false],
      ['01', false],
    ]);
  });

  it('never deactivates a local branch: closed at RRA or unknown to RRA is flagged rraMismatch', async () => {
    const tin = setup.company.tin!;
    const local = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '07', name: 'Local only' } });
    vsdc.reply('/branches/selectBranches', () => vsdcOk({ bhfList: [branchRow(tin, { bhfSttsCd: '02' })] }));

    const response = await request(app).post('/api/v1/rra/sync/branches').set(setup.admin.auth).expect(200);
    expect(response.body).toMatchObject({ created: 0, mismatches: 2 });

    const closed = await prisma.branch.findUniqueOrThrow({ where: { companyId_bhfId: { companyId: setup.company.id, bhfId: '01' } } });
    expect(closed).toMatchObject({ active: true, rraStatusCode: '02', rraMismatch: true });
    expect(await prisma.branch.findUniqueOrThrow({ where: { id: local.id } })).toMatchObject({ active: true, rraMismatch: true, rraSyncedAt: null });

    // RRA reopens it: the flag clears on the next sync.
    vsdc.reply('/branches/selectBranches', () => vsdcOk({ bhfList: [branchRow(tin)] }));
    const reopened = await request(app).post('/api/v1/rra/sync/branches').set(setup.admin.auth).expect(200);
    expect(reopened.body.mismatches).toBe(1);
    expect(await prisma.branch.findUniqueOrThrow({ where: { companyId_bhfId: { companyId: setup.company.id, bhfId: '01' } } })).toMatchObject({ rraMismatch: false });

    // Rows of another TIN are ignored.
    vsdc.reply('/branches/selectBranches', () => vsdcOk({ bhfList: [branchRow('111111111', { bhfId: '09' })] }));
    await request(app).post('/api/v1/rra/sync/branches').set(setup.admin.auth).expect(200);
    expect(await prisma.branch.findUnique({ where: { companyId_bhfId: { companyId: setup.company.id, bhfId: '09' } } })).toBeNull();

    const states = await request(app).get('/api/v1/rra/sync/company').set(setup.admin.auth).expect(200);
    expect(states.body.data.map((state: { kind: string; lastResultCd: string | null }) => [state.kind, state.lastResultCd])).toEqual([
      ['notices', expect.any(String)],
      ['branches', '000'],
    ]);
  });
});
