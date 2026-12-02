import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_LAST_REQ_DT } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { validate } from './itemClasses.service.js';
import { ITEM_CLASS_CHUNK, upsertItemClasses } from './rra.sync.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let cashier: Record<string, string>;

const ADJECTIVES = ['Steel', 'Plastic', 'Wooden', 'Copper', 'Glass', 'Paper', 'Rubber', 'Cotton', 'Leather', 'Ceramic'];
const NOUNS = ['bolts', 'pipes', 'tables', 'cables', 'bottles', 'products', 'gloves', 'shirts', 'bags', 'tiles', 'valves', 'boxes'];
const USES = ['for construction', 'for kitchens', 'for hospitals', 'for offices', 'for farms', 'for schools', 'for vehicles'];

/** 50 000 synthetic classes under the "99" prefix (real RRA codes never start with 99). */
const perfRow = (i: number) => ({
  code: `99${String(i).padStart(8, '0')}`,
  name: `${ADJECTIVES[i % 10]} ${NOUNS[Math.floor(i / 10) % 12]} ${USES[Math.floor(i / 120) % 7]} ${i}`,
  level: (i % 3) + 3,
  taxTyCd: i % 2 ? 'B' : null,
  majorTarget: null,
  active: i % 97 !== 0,
});

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'ITEM CLASS LTD');
  cashier = (await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] })).auth;
  const rows = Array.from({ length: 50_000 }, (_, i) => perfRow(i));
  for (let start = 0; start < rows.length; start += ITEM_CLASS_CHUNK) await upsertItemClasses(prisma, rows.slice(start, start + ITEM_CLASS_CHUNK));
  await prisma.$executeRaw`ANALYZE "ItemClass"`;
}, 120_000);
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});
beforeEach(() => {
  vsdc.requests.length = 0;
});

describe('GET /rra/item-classes (CMSR-26)', () => {
  it('matches digits as a code prefix, in code order', async () => {
    const response = await request(app).get('/api/v1/rra/item-classes?q=990001234').set(cashier).expect(200);
    const codes = response.body.data.map((row: { code: string }) => row.code);
    expect(codes.length).toBeGreaterThan(0);
    expect(codes.every((code: string) => code.startsWith('990001234'))).toBe(true);
    expect([...codes].sort()).toEqual(codes);
  });

  it('orders text matches by similarity and honours level and limit', async () => {
    const response = await request(app).get('/api/v1/rra/item-classes?q=steel%20bolts%20construction&limit=5').set(cashier).expect(200);
    expect(response.body.data).toHaveLength(5);
    expect(response.body.data[0].name).toMatch(/^Steel bolts for construction/);
    const level4 = await request(app).get('/api/v1/rra/item-classes?q=copper%20cables&level=3&limit=50').set(cashier).expect(200);
    expect(level4.body.data.length).toBeGreaterThan(0);
    expect(level4.body.data.every((row: { level: number }) => row.level === 3)).toBe(true);
    const defaults = await request(app).get('/api/v1/rra/item-classes?q=glass').set(cashier).expect(200);
    expect(defaults.body.data).toHaveLength(20);
  });

  it('never returns inactive classes', async () => {
    // i = 97 is inactive (i % 97 === 0).
    const response = await request(app).get('/api/v1/rra/item-classes?q=9900000097').set(cashier).expect(200);
    expect(response.body.data).toEqual([]);
  });

  it('answers in under 300 ms at p95 over 50 000 classes', async () => {
    const terms = ['steel', 'plastic pipes', 'gloves hospitals', 'paper products', '9900', '99001', '990123', 'leather bags offices', 'tiles', 'rubber valves farms'];
    const durations: number[] = [];
    for (let round = 0; round < 4; round++) {
      for (const term of terms) {
        const started = performance.now();
        await request(app).get(`/api/v1/rra/item-classes?q=${encodeURIComponent(term)}`).set(cashier).expect(200);
        durations.push(performance.now() - started);
      }
    }
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.ceil(durations.length * 0.95) - 1]!;
    console.info(`item-class search p95 ${p95.toFixed(1)} ms over ${durations.length} requests`);
    expect(p95).toBeLessThan(300);
  }, 30_000);

  it('treats SQL and LIKE wildcards in the search as plain text', async () => {
    const before = await prisma.itemClass.count();
    const attacks = [`'; DROP TABLE "ItemClass"; --`, `%' OR '1'='1`, `steel') OR 1=1 --`, '%', '_', '99%', `\\`];
    for (const q of attacks) {
      const response = await request(app).get(`/api/v1/rra/item-classes?q=${encodeURIComponent(q)}`).set(cashier).expect(200);
      expect(Array.isArray(response.body.data)).toBe(true);
      if (q === '%' || q === '_' || q === '99%') expect(response.body.data).toEqual([]);
    }
    expect(await prisma.itemClass.count()).toBe(before);
    await request(app).get('/api/v1/rra/item-classes?level=1;DROP').set(cashier).expect(400);
    await request(app).get('/api/v1/rra/item-classes?limit=500').set(cashier).expect(400);
  });
});

describe('itemClasses.validate', () => {
  it('accepts an active class and rejects inactive or unknown ones with 422 ITEM_CLASS_INVALID', async () => {
    await expect(validate('9900000001')).resolves.toMatchObject({ code: '9900000001', active: true });
    await expect(validate('9900000097')).rejects.toMatchObject({ status: 422, code: 'ITEM_CLASS_INVALID', details: { field: 'itemClsCd' } });
    await expect(validate('1')).rejects.toMatchObject({ code: 'ITEM_CLASS_INVALID' });
    await expect(validate(null)).rejects.toMatchObject({ code: 'ITEM_CLASS_INVALID' });
  });
});

describe('POST /rra/sync/item-classes', () => {
  it('upserts every class (chunks of 1000), updates existing ones and advances lastReqDt', async () => {
    await prisma.syncState.deleteMany({ where: { kind: 'itemClasses' } });
    const list = Array.from({ length: 2_500 }, (_, i) => ({
      itemClsCd: `98${String(i).padStart(6, '0')}`,
      itemClsNm: `Synced class ${i}`,
      itemClsLvl: 4,
      taxTyCd: i === 0 ? 'B' : null,
      mjrTgYn: i === 0 ? 'N' : null,
      useYn: i === 1 ? 'N' : 'Y',
    }));
    list.push({ itemClsCd: 'not-digits', itemClsNm: 'Malformed', itemClsLvl: 1, taxTyCd: null, mjrTgYn: null, useYn: 'Y' });
    vsdc.reply('/itemClass/selectItemsClass', () => vsdcOk({ itemClsList: list }));

    const response = await request(app).post('/api/v1/rra/sync/item-classes').set(setup.admin.auth).expect(200);
    expect(vsdc.bodies('/itemClass/selectItemsClass')).toEqual([{ tin: setup.company.tin, bhfId: '00', lastReqDt: INITIAL_LAST_REQ_DT }]);
    expect(response.body).toMatchObject({ kind: 'itemClasses', resultCd: '000', upserted: 2_500 });
    expect(await prisma.itemClass.count({ where: { code: { startsWith: '98' } } })).toBe(2_500);
    expect(await prisma.itemClass.findUnique({ where: { code: '98000000' } })).toMatchObject({ taxTyCd: 'B', majorTarget: false, active: true });
    expect(await prisma.itemClass.findUnique({ where: { code: '98000001' } })).toMatchObject({ active: false });

    // A later download renames a class: same row, new name.
    vsdc.reply('/itemClass/selectItemsClass', () =>
      vsdcOk({ itemClsList: [{ itemClsCd: '98000002', itemClsNm: 'Renamed class', itemClsLvl: 4, useYn: 'Y' }] }),
    );
    await request(app).post('/api/v1/rra/sync/item-classes').set(setup.admin.auth).expect(200);
    expect(vsdc.bodies('/itemClass/selectItemsClass')[1]).toMatchObject({ lastReqDt: response.body.lastReqDt });
    expect(await prisma.itemClass.findUnique({ where: { code: '98000002' } })).toMatchObject({ name: 'Renamed class' });
  });

  it('keeps lastReqDt when the VSDC refuses and is limited to settings.manage', async () => {
    const before = (await prisma.syncState.findUniqueOrThrow({ where: { kind: 'itemClasses' } })).lastReqDt;
    vsdc.reply('/itemClass/selectItemsClass', () => ({ resultCd: '990', resultMsg: 'The maxium number of views are exceeded', resultDt: '', data: null }));
    const response = await request(app).post('/api/v1/rra/sync/item-classes').set(setup.admin.auth).expect(422);
    expect(response.body.error).toMatchObject({ code: 'VSDC_LIMIT_EXCEEDED', details: { rraResultCd: '990', action: 'RETRY' } });
    expect((await prisma.syncState.findUniqueOrThrow({ where: { kind: 'itemClasses' } })).lastReqDt).toBe(before);
    await request(app).post('/api/v1/rra/sync/item-classes').set(cashier).expect(403);
  });
});

describe('fuzzy search', () => {
  it('still finds classes when the text has a typo', async () => {
    const response = await request(app).get('/api/v1/rra/item-classes?q=Plastc%20pipes%20for%20kitchns').set(cashier).expect(200);
    expect(response.body.data.length).toBeGreaterThan(0);
    expect(response.body.data[0].name).toMatch(/^Plastic pipes for kitchens/);
  });
});
