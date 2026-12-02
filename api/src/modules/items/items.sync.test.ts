import request from 'supertest';
import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CODE_CLASSES, type CreateItemInput } from '@cmsr/shared';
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
import { createTestCompany } from '../../test/helpers.js';
import { SAVE_ITEMS_PATH, SELECT_ITEMS_PATH, toSaveItemsReq } from './item.vsdc-mapper.js';
import { ITEM_SOURCE_TYPE, markItemFailed, markItemSent } from './items.sync.js';

const app = createApp();
const CLASS = '5059690800';
const OTHER_CLASS = '5059690801';
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;

const outboxDeps = () => createPrismaOutboxDeps(prisma, { timeoutMs: 2_000, maxAttempts: 2, notifyDead: async () => {} });
const rowsOf = (itemId: string) => prisma.outbox.findMany({ where: { sourceType: ITEM_SOURCE_TYPE, sourceId: itemId }, orderBy: { id: 'asc' } });

/** Spec sample (issue description, /items/saveItems). */
const SPEC_SAMPLE = {
  tin: '999991130',
  bhfId: '00',
  itemCd: 'RW1NTXU0000006',
  itemClsCd: '5059690800',
  itemTyCd: '1',
  itemNm: 'test material item 3',
  itemStdNm: null,
  orgnNatCd: 'RW',
  pkgUnitCd: 'NT',
  qtyUnitCd: 'U',
  taxTyCd: 'B',
  btchNo: null,
  bcd: null,
  dftPrc: 3500,
  grpPrcL1: 3500,
  grpPrcL2: 3500,
  grpPrcL3: 3500,
  grpPrcL4: 3500,
  grpPrcL5: null,
  addInfo: null,
  sftyQty: null,
  isrcAplcbYn: 'N',
  useYn: 'Y',
  regrNm: 'Admin',
  regrId: 'Admin',
  modrNm: 'Admin',
  modrId: 'Admin',
};

const rraRow = (overrides: Record<string, unknown> = {}) => {
  const { regrNm: _a, regrId: _b, modrNm: _c, modrId: _d, bhfId: _e, ...row } = SPEC_SAMPLE;
  return { ...row, regBhfId: '00', rraModYn: 'N', ...overrides };
};

async function seedRraLists() {
  for (const [cls, name] of [
    [CODE_CLASSES.TAX_TYPE, 'Tax Type'],
    [CODE_CLASSES.COUNTRY, 'Country'],
    [CODE_CLASSES.QUANTITY_UNIT, 'Quantity Unit'],
    [CODE_CLASSES.PACKAGING_UNIT, 'Packing Unit'],
  ] as const) {
    await prisma.codeClass.upsert({ where: { cls }, create: { cls, name }, update: {} });
  }
  for (const [cls, cd] of [
    [CODE_CLASSES.TAX_TYPE, 'B'],
    [CODE_CLASSES.COUNTRY, 'RW'],
    [CODE_CLASSES.QUANTITY_UNIT, 'U'],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT'],
  ] as const) {
    await prisma.code.upsert({ where: { cls_cd: { cls, cd } }, create: { cls, cd, name: cd, active: true }, update: { active: true } });
  }
  for (const code of [CLASS, OTHER_CLASS]) {
    await prisma.itemClass.upsert({ where: { code }, create: { code, name: `Class ${code}`, level: 4, taxTyCd: 'B' }, update: { active: true } });
  }
}

const body = (overrides: Partial<CreateItemInput> = {}): CreateItemInput => ({
  itemClsCd: CLASS,
  itemTyCd: 'RAW_MATERIAL',
  name: 'test material item 3',
  originCountry: 'RW',
  pkgUnitCd: 'NT',
  qtyUnitCd: 'U',
  taxTyCd: 'B',
  defaultPrice: '3500',
  priceL1: '3500',
  priceL2: '3500',
  priceL3: '3500',
  priceL4: '3500',
  ...overrides,
});

async function createItem(company: { admin: { auth: Record<string, string> } }, overrides: Partial<CreateItemInput> = {}) {
  const response = await request(app).post('/api/v1/items').set(company.admin.auth).send(body(overrides)).expect(201);
  return response.body as { id: string; itemCd: string; syncStatus: string };
}

beforeAll(async () => {
  await seedRraLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'ITEM SYNC LTD');
  registerOnSent(ITEM_SOURCE_TYPE, markItemSent);
  registerOnDead(ITEM_SOURCE_TYPE, markItemFailed);
});
beforeEach(() => {
  vsdc.reply(SAVE_ITEMS_PATH, () => vsdcOk(null));
});
afterAll(async () => {
  unregisterOnSent(ITEM_SOURCE_TYPE);
  unregisterOnDead(ITEM_SOURCE_TYPE);
  await vsdc.close();
  await prisma.$disconnect();
});

describe('toSaveItemsReq (Item → /items/saveItems)', () => {
  it('equals the spec sample JSON', () => {
    const D = (value: string) => new Prisma.Decimal(value);
    const payload = toSaveItemsReq(
      {
        itemCd: 'RW1NTXU0000006',
        itemClsCd: '5059690800',
        itemTyCd: 'RAW_MATERIAL',
        name: 'test material item 3',
        standardName: null,
        originCountry: 'RW',
        pkgUnitCd: 'NT',
        qtyUnitCd: 'U',
        taxTyCd: 'B',
        batchNo: null,
        barcode: '',
        defaultPrice: D('3500.00'),
        priceL1: D('3500.00'),
        priceL2: D('3500.00'),
        priceL3: D('3500.00'),
        priceL4: D('3500.00'),
        priceL5: null,
        safetyQty: null,
        insuranceApplicable: false,
        active: true,
      },
      { username: 'Admin', fullName: 'Admin' },
    );
    expect(JSON.parse(JSON.stringify({ tin: '999991130', bhfId: '00', ...payload }))).toStrictEqual(SPEC_SAMPLE);
  });

  it('maps enums, Y/N flags and rounds decimals to 2 places', () => {
    const payload = toSaveItemsReq(
      {
        itemCd: 'RW3NTU0000001',
        itemClsCd: CLASS,
        itemTyCd: 'SERVICE',
        name: 'Delivery',
        standardName: ' Delivery service ',
        originCountry: 'RW',
        pkgUnitCd: 'NT',
        qtyUnitCd: 'U',
        taxTyCd: 'A',
        batchNo: 'B1',
        barcode: '123',
        defaultPrice: new Prisma.Decimal('1999.995'),
        priceL1: null,
        priceL2: new Prisma.Decimal('10.5'),
        priceL3: null,
        priceL4: null,
        priceL5: new Prisma.Decimal('1'),
        safetyQty: new Prisma.Decimal('2.5'),
        insuranceApplicable: true,
        active: false,
      },
      { username: 'jane', fullName: null },
    );
    expect(payload).toMatchObject({
      itemTyCd: '3',
      itemStdNm: 'Delivery service',
      btchNo: 'B1',
      bcd: '123',
      dftPrc: 2000,
      grpPrcL2: 10.5,
      grpPrcL5: 1,
      sftyQty: 2.5,
      isrcAplcbYn: 'Y',
      useYn: 'N',
      regrNm: 'jane',
      modrId: 'jane',
    });
  });
});

describe('item push to RRA (outbox)', () => {
  it('create queues one saveItems row in the same transaction; the worker sends it and the item becomes SENT', async () => {
    const item = await createItem(setup);
    expect(item.syncStatus).toBe('PENDING');
    const [row, ...rest] = await rowsOf(item.id);
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ endpoint: '/items/saveItems', deviceId: setup.device.id, status: 'PENDING' });
    expect(row!.payload).toMatchObject({ itemCd: item.itemCd, itemTyCd: '1', dftPrc: 3500, grpPrcL5: null, useYn: 'Y' });

    vsdc.requests.length = 0;
    await processDeviceOutbox(setup.device.id, outboxDeps());
    const sent = vsdc.bodies(SAVE_ITEMS_PATH).find((sentBody) => sentBody.itemCd === item.itemCd);
    expect(sent).toMatchObject({ tin: setup.company.tin, bhfId: '00', itemCd: item.itemCd });

    const stored = await prisma.item.findUniqueOrThrow({ where: { id: item.id } });
    expect(stored).toMatchObject({ syncStatus: 'SENT', syncError: null });
    expect(stored.firstSentAt).not.toBeNull();
  });

  it('update and deactivation queue the item again (useYn N)', async () => {
    const item = await createItem(setup);
    await processDeviceOutbox(setup.device.id, outboxDeps());
    const updated = await request(app).patch(`/api/v1/items/${item.id}/active`).set(setup.admin.auth).send({ active: false }).expect(200);
    expect(updated.body).toMatchObject({ syncStatus: 'PENDING', locked: true });
    const rows = await rowsOf(item.id);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.payload).toMatchObject({ itemCd: item.itemCd, useYn: 'N' });
  });

  it('a rejected item is FAILED with the last error visible; resync queues it again', async () => {
    vsdc.reply(SAVE_ITEMS_PATH, () => vsdcOk(null, '910'));
    const item = await createItem(setup);
    await processDeviceOutbox(setup.device.id, outboxDeps());
    const failed = await request(app).get(`/api/v1/items/${item.id}`).set(setup.admin.auth).expect(200);
    expect(failed.body.syncStatus).toBe('FAILED');
    expect(failed.body.syncError).toMatch(/^\[910\]/);

    vsdc.reply(SAVE_ITEMS_PATH, () => vsdcOk(null));
    const resynced = await request(app).post(`/api/v1/items/${item.id}/resync`).set(setup.admin.auth).expect(200);
    expect(resynced.body).toMatchObject({ syncStatus: 'PENDING', syncError: null });
    await request(app).post(`/api/v1/items/${item.id}/resync`).set(setup.admin.auth).expect(409);
    await processDeviceOutbox(setup.device.id, outboxDeps());
    expect((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).syncStatus).toBe('SENT');
  });

  it('resync-failed queues every FAILED item', async () => {
    vsdc.reply(SAVE_ITEMS_PATH, () => vsdcOk(null, '911'));
    const first = await createItem(setup, { name: 'Failing 1' });
    const second = await createItem(setup, { name: 'Failing 2' });
    await processDeviceOutbox(setup.device.id, outboxDeps());
    const result = await request(app).post('/api/v1/items/resync-failed').set(setup.admin.auth).expect(200);
    expect(result.body.queued).toBeGreaterThanOrEqual(2);
    for (const id of [first.id, second.id]) expect((await prisma.item.findUniqueOrThrow({ where: { id } })).syncStatus).toBe('PENDING');
    await processDeviceOutbox(setup.device.id, outboxDeps());
  });

  it('without an initialized device the item stays PENDING with no row; resync answers 423', async () => {
    const plain = await createTestCompany('NO DEVICE ITEMS LTD');
    const item = await createItem(plain);
    expect(item.syncStatus).toBe('PENDING');
    expect(await rowsOf(item.id)).toHaveLength(0);
    await request(app).post(`/api/v1/items/${item.id}/resync`).set(plain.admin.auth).expect(423);
  });
});

describe('POST /items/restore-from-rra', () => {
  it('rebuilds the catalogue of an empty install; the next generated code is max + 1', async () => {
    const fresh = await createCompanyWithDevice(vsdc.url, 'RESTORE LTD');
    vsdc.reply(SELECT_ITEMS_PATH, () =>
      vsdcOk({
        itemList: [
          rraRow(),
          rraRow({ itemCd: 'RW1NTU0000004', itemNm: 'Old sugar', useYn: 'N', bcd: '600100' }),
          rraRow({ itemCd: 'RW1NTU0000012', itemNm: 'Reclassified', itemClsCd: OTHER_CLASS, rraModYn: 'Y', grpPrcL5: '120.5' }),
          rraRow({ itemCd: 'RW1NTU0000013', itemNm: 'Free', dftPrc: 0 }),
        ],
      }),
    );
    vsdc.requests.length = 0;
    const response = await request(app).post('/api/v1/items/restore-from-rra').set(fresh.admin.auth).expect(200);
    expect(response.body).toMatchObject({ created: 3, updated: 0, reclassified: 1 });
    expect(response.body.skipped).toEqual([{ itemCd: 'RW1NTU0000013', reason: expect.stringContaining('dftPrc') }]);
    expect(vsdc.bodies(SELECT_ITEMS_PATH).at(-1)).toEqual({ tin: fresh.company.tin, bhfId: '00', lastReqDt: '20000101000000' });

    const items = await prisma.item.findMany({ where: { companyId: fresh.company.id }, orderBy: { itemCd: 'asc' } });
    expect(items.map((item) => [item.itemCd, item.active, item.syncStatus])).toEqual([
      ['RW1NTU0000004', false, 'SENT'],
      ['RW1NTU0000012', true, 'SENT'],
      ['RW1NTXU0000006', true, 'SENT'],
    ]);
    expect(items[1]).toMatchObject({ itemClsCd: OTHER_CLASS, itemTyCd: 'RAW_MATERIAL' });
    expect(items[1]!.priceL5?.toFixed(2)).toBe('120.50');
    expect(items[0]!.barcode).toBe('600100');
    expect(await prisma.outbox.count({ where: { companyId: fresh.company.id } })).toBe(0);

    // Skipped RRA codes still reserve their number: 13 is the highest RW1NTU code RRA holds.
    const next = await createItem(fresh, { name: 'After restore' });
    expect(next.itemCd).toBe('RW1NTU0000014');
  });

  it('existing items: in-sync items take RRA fields, unsent local edits are kept except RRA classification', async () => {
    const company = await createCompanyWithDevice(vsdc.url, 'RESTORE EXISTING LTD');
    const synced = await createItem(company, { name: 'Synced' });
    const pending = await createItem(company, { name: 'Local edit' });
    await prisma.item.update({ where: { id: synced.id }, data: { syncStatus: 'SENT', firstSentAt: new Date() } });
    vsdc.reply(SELECT_ITEMS_PATH, () =>
      vsdcOk({
        itemList: [
          rraRow({ itemCd: synced.itemCd, itemNm: 'Synced (RRA name)', dftPrc: 4000 }),
          rraRow({ itemCd: pending.itemCd, itemNm: 'Old RRA name', itemClsCd: OTHER_CLASS, rraModYn: 'Y' }),
        ],
      }),
    );
    const response = await request(app).post('/api/v1/items/restore-from-rra').set(company.admin.auth).expect(200);
    expect(response.body).toMatchObject({ created: 0, updated: 2, reclassified: 1, skipped: [] });
    const [a, b] = await Promise.all([synced.id, pending.id].map((id) => prisma.item.findUniqueOrThrow({ where: { id } })));
    expect(a).toMatchObject({ name: 'Synced (RRA name)' });
    expect(a!.defaultPrice.toFixed(2)).toBe('4000.00');
    expect(b).toMatchObject({ name: 'Local edit', itemClsCd: OTHER_CLASS, syncStatus: 'PENDING' });
  });

  it('001 (nothing on RRA) returns zero counts; needs settings.manage and a device', async () => {
    vsdc.reply(SELECT_ITEMS_PATH, () => vsdcOk(null, '001'));
    const response = await request(app).post('/api/v1/items/restore-from-rra').set(setup.admin.auth).expect(200);
    expect(response.body).toEqual({ created: 0, updated: 0, reclassified: 0, skipped: [] });

    const plain = await createTestCompany('NO DEVICE RESTORE LTD');
    await request(app).post('/api/v1/items/restore-from-rra').set(plain.admin.auth).expect(423);
  });
});
