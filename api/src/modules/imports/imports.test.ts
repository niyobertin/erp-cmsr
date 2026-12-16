import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Decimal } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { plusOneSecond } from './imports.service.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { SELECT_IMPORT_ITEMS_PATH } from './imports.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let answer: { resultCd: string; items: Record<string, unknown>[] };

/** The sample declaration of the issue (T24). */
const sample = () => ({
  taskCd: '2239078', dclDe: '20260120', itemSeq: 1, dclNo: 'C3460-2019-TZDL', hsCd: '20055900000', itemNm: 'BAKED BEANS', imptItemsttsCd: '2',
  orgnNatCd: 'BR', exptNatCd: 'BR', pkg: 2922, pkgUnitCd: null, qty: 19946, qtyUnitCd: 'KGM', totWt: 19945.57, netWt: 19945.57,
  spplrNm: 'ODERICH CONSERVA QUALIDADE BRASIL', agntNm: 'BN METRO Ltd', invcFcurAmt: 296865.6, invcFcurCd: 'USD', invcFcurExcrt: 929.79,
});

const sync = (body: Record<string, unknown> = {}, auth = setup.admin.auth) => request(app).post('/api/v1/rra/sync/imports').set(auth).send(body);
const list = (query = '', auth = setup.admin.auth) => request(app).get(`/api/v1/imports${query}`).set(auth);

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'IMPORTS LTD');
});
beforeEach(async () => {
  answer = { resultCd: '000', items: [sample()] };
  vsdc.reply(SELECT_IMPORT_ITEMS_PATH, () => (answer.resultCd === '000' ? vsdcOk({ itemList: answer.items }) : vsdcOk(null, answer.resultCd)));
  vsdc.requests.length = 0;
  await prisma.importItem.deleteMany({ where: { companyId: setup.company.id } });
  await prisma.syncState.deleteMany({ where: { kind: `imports:${setup.hq.id}` } });
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('import declarations inbox (CMSR-66, T24)', () => {
  it('stores the sample declaration, every field mapped, and lists it with status and RWF value', async () => {
    const res = await sync().expect(200);
    expect(res.body).toMatchObject({ resultCd: '000', received: 1, updated: 0, lastReqDt: expect.stringMatching(/^\d{14}$/) });
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH)[0]).toMatchObject({ tin: setup.company.tin, bhfId: '00', lastReqDt: '20180101000001' }); // the saved date plus one second

    const rows = await list().expect(200);
    expect(rows.body.total).toBe(1);
    expect(rows.body.data[0]).toMatchObject({
      taskCd: '2239078', declarationDate: '2026-01-20', itemSeq: 1, declarationNo: 'C3460-2019-TZDL', hsCode: '20055900000', itemName: 'BAKED BEANS',
      originCountry: 'BR', exportCountry: 'BR', pkg: '2922.00', pkgUnitCd: null, qty: '19946.00', qtyUnitCd: 'KGM', totalWeight: '19945.57', netWeight: '19945.57',
      supplierName: 'ODERICH CONSERVA QUALIDADE BRASIL', agentName: 'BN METRO Ltd', fcurAmount: '296865.60', fcurCode: 'USD', fcurRate: '929.79',
      statusCd: '2', statusLabel: 'Waiting', mappedItemId: null, landedCost: null,
    });
    // RWF value = foreign amount × exchange rate, with the decimals kept.
    expect(rows.body.data[0].rwfValue).toBe(new Decimal('296865.60').times('929.79').toFixed(2));
    const one = await request(app).get(`/api/v1/imports/${rows.body.data[0].id}`).set(setup.admin.auth).expect(200);
    expect(one.body.id).toBe(rows.body.data[0].id);
  });

  it('a second sync is idempotent: same rows updated, none duplicated, the saved date moves forward', async () => {
    await sync().expect(200);
    const first = (await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt;
    answer.items = [{ ...sample(), qty: 20000 }];
    const again = await sync().expect(200);
    expect(again.body).toMatchObject({ received: 0, updated: 1 });
    expect(await prisma.importItem.count({ where: { companyId: setup.company.id } })).toBe(1);
    expect((await prisma.importItem.findFirstOrThrow({ where: { companyId: setup.company.id } })).qty.toFixed(2)).toBe('20000.00');
    // The next request asks RRA from the saved date plus one second.
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH)[1]).toMatchObject({ lastReqDt: plusOneSecond(first) });
    // The screen and the report show the saved request date.
    const state = (await request(app).get('/api/v1/imports/sync-state').set(setup.admin.auth).expect(200)).body;
    expect(state.lastReqDt).toBe((await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt);
    expect(state.lastSyncAt).toBeTruthy();
  });

  it('never overwrites an approved or cancelled status set here, nor the mapping and landed cost', async () => {
    await sync().expect(200);
    const row = await prisma.importItem.findFirstOrThrow({ where: { companyId: setup.company.id } });
    const item = await prisma.item.create({
      data: { companyId: setup.company.id, itemCd: 'RW2NTU0099991', itemClsCd: '5059690800', itemTyCd: 'FINISHED_PRODUCT', name: 'Mapped', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '100' },
    }).catch(() => null);
    await prisma.importItem.update({ where: { id: row.id }, data: { statusCd: '3', landedCost: '1234.50', mappedItemId: item?.id ?? null } });
    answer.items = [{ ...sample(), imptItemsttsCd: '2', hsCd: '99999999999' }];
    await sync().expect(200);
    const after = await prisma.importItem.findUniqueOrThrow({ where: { id: row.id } });
    expect(after).toMatchObject({ statusCd: '3', hsCd: '99999999999' }); // other fields follow RRA, the local decision stays
    expect(after.landedCost?.toFixed(2)).toBe('1234.50');
    expect(after.mappedItemId).toBe(item?.id ?? null);
    // A status that was only ever RRA's (waiting) does follow RRA.
    await prisma.importItem.update({ where: { id: row.id }, data: { statusCd: '2' } });
    answer.items = [{ ...sample(), imptItemsttsCd: '1' }];
    await sync().expect(200);
    expect((await prisma.importItem.findUniqueOrThrow({ where: { id: row.id } })).statusCd).toBe('1');
  });

  it('refuses a manual request date that is not later than the last successful one', async () => {
    await sync().expect(200);
    const saved = (await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt;
    const calls = vsdc.bodies(SELECT_IMPORT_ITEMS_PATH).length;
    const older = await sync({ lastReqDt: '20200101000000' }).expect(422);
    expect(older.body.error).toMatchObject({ code: 'REQUEST_DATE_TOO_OLD', message: `Request date must be later than ${saved}`, details: { lastReqDt: saved } });
    const same = await sync({ lastReqDt: saved }).expect(422);
    expect(same.body.error.code).toBe('REQUEST_DATE_TOO_OLD');
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH).length).toBe(calls); // RRA was never asked
    // A date in the future of the saved one is accepted (also as yyyy-MM-dd) and is what RRA is asked with.
    const next = await sync({ lastReqDt: '2099-01-01' }).expect(200);
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH).at(-1)).toMatchObject({ lastReqDt: '20990101000000' });
    expect(next.body.lastReqDt).toMatch(/^\d{14}$/);
    await sync({ lastReqDt: 'yesterday' }).expect(400);
  });

  it('an older manual date is fine on the very first sync (nothing saved yet)', async () => {
    await sync({ lastReqDt: '2020-05-24' }).expect(200);
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH)[0]).toMatchObject({ lastReqDt: '20200524000000' });
  });

  it('adds one second to the saved date, and leaves the saved date alone when RRA sends nothing', async () => {
    expect(plusOneSecond('20261231235959')).toBe('20270101000000');
    expect(plusOneSecond('20180101000000')).toBe('20180101000001');
    answer.resultCd = '001';
    const none = await sync().expect(200);
    expect(none.body).toMatchObject({ resultCd: '001', received: 0, lastReqDt: '20180101000000' });
    const state = await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } });
    expect(state.lastReqDt).toBe('20180101000000'); // nothing came: the date did not move
    expect(state.lastSyncAt).toBeTruthy(); // but the pull itself is recorded
    // Rows came: the date moves forward; an empty pull after that keeps it, and the next ask is that date + 1 second.
    answer.resultCd = '000';
    answer.items = [sample()];
    await sync().expect(200);
    const moved = (await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt;
    expect(moved).not.toBe('20180101000000');
    answer.resultCd = '001';
    answer.items = [];
    await sync().expect(200);
    expect((await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt).toBe(moved);
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH).at(-1)).toMatchObject({ lastReqDt: plusOneSecond(moved) });
    answer.resultCd = '999';
    await sync().expect(200);
    expect((await prisma.syncState.findUniqueOrThrow({ where: { kind: `imports:${setup.hq.id}` } })).lastReqDt).toBe(moved);
  });

  it('skips a malformed row instead of storing half of it, and answers 503 when the VSDC is down', async () => {
    answer.items = [sample(), { taskCd: '1', dclDe: 'bad-date', itemSeq: 1 }];
    const res = await sync().expect(200);
    expect(res.body).toMatchObject({ received: 1, unreadable: 1, lastReqDt: '20180101000000' });
    // The request date did not move, so RRA is asked for the same period again; once readable, the row arrives.
    answer.items = [sample(), { ...sample(), itemSeq: 2 }];
    const again = await sync().expect(200);
    expect(again.body).toMatchObject({ received: 1, updated: 1, unreadable: 0 });
    expect(again.body.lastReqDt).not.toBe('20180101000000');
    expect(vsdc.bodies(SELECT_IMPORT_ITEMS_PATH).map((body) => body.lastReqDt)).toEqual(['20180101000001', '20180101000001']);
    vsdc.down(SELECT_IMPORT_ITEMS_PATH);
    expect((await sync().expect(503)).body.error.code).toBe('VSDC_UNAVAILABLE');
  });

  it('filters by status, declaration date and text, and keeps companies apart', async () => {
    answer.items = [
      sample(),
      { ...sample(), taskCd: '2239079', dclDe: '20260301', dclNo: 'C1-2026', itemNm: 'TOMATO PASTE', imptItemsttsCd: '3', spplrNm: 'ITALIAN EXPORTER', hsCd: '20029000000' },
    ];
    await sync().expect(200);
    expect((await list().expect(200)).body.data.map((r: { declarationNo: string }) => r.declarationNo)).toEqual(['C1-2026', 'C3460-2019-TZDL']); // newest first
    expect((await list('?status=3').expect(200)).body.total).toBe(1);
    expect((await list('?from=2026-02-01&to=2026-12-31').expect(200)).body.data[0].itemName).toBe('TOMATO PASTE');
    expect((await list('?q=italian').expect(200)).body.total).toBe(1);
    expect((await list('?q=baked').expect(200)).body.total).toBe(1);
    const stranger = await createTestCompany('OTHER IMPORTS CO');
    expect((await list('', stranger.admin.auth).expect(200)).body.total).toBe(0);
    const id = (await list('?status=3').expect(200)).body.data[0].id;
    await request(app).get(`/api/v1/imports/${id}`).set(stranger.admin.auth).expect(404);
  });

  it('only imports.manage syncs; purchasing, the Auditor and reports read; the audit trail records each sync', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const stockKeeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await sync({}, cashier.auth).expect(403);
    await sync({}, auditor.auth).expect(403);
    await list('', cashier.auth).expect(403);
    await list('', auditor.auth).expect(200);
    await sync({}, stockKeeper.auth).expect(200);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'SyncState', entityId: `imports:${setup.hq.id}` }, orderBy: { id: 'asc' } });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs.at(-1)!.after).toMatchObject({ received: 1 });
  });
});
