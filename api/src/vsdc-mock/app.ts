/**
 * Stateful VSDC simulator for development and automated tests (never a fiscal device).
 *
 * It answers the 20 VSDC endpoints the CIS uses with the response envelope and data shapes of the RRA
 * VSDC specification v1.0.5. All signatures, identifiers and fixture data are SYNTHETIC. Behaviour the
 * specification does not document is marked "ASSUMPTION" below and must be checked against the official
 * VSDC runtime (see docs/dev/vsdc-simulator.md).
 *
 * State per device (tin + bhfId): initialization, receipt counters per type (salesTyCd + rcptTyCd) and in
 * total, signed sales by invcNo, purchase codes used, items, compositions, customers, users, insurances,
 * purchases, import statuses, stock movements and stock master quantities.
 *
 * Failure controls, per request (headers) or for the next N requests (POST /__sim/scenarios):
 *   x-mock-result: 882        answer with that result code and no data, without changing state
 *   x-mock-delay: 15000       wait before answering (the CIS sees a timeout)
 *   x-mock-down: 1            close the connection without answering, without changing state
 *   x-mock-lose-response: 1   process the request (state changes) and then close the connection
 * Inspection: GET/DELETE /__sim/requests (alias /__requests), GET /__sim/state, POST /__sim/reset.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import express, { type Express, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CODE_CLASSES_FIXTURE,
  ITEM_CLASSES_FIXTURE,
  NOTICES_FIXTURE,
  TAXPAYERS_FIXTURE,
  branchesFixture,
  importItemsFixture,
  incomingPurchasesFixture,
} from './fixtures.js';

const MESSAGES: Record<string, string> = {
  '000': 'It is succeeded',
  '001': 'There is no search result',
  '881': 'Purchase code is a mandatory',
  '882': 'Purchase code is invalid',
  '883': 'Purchase code is already used',
  '884': 'Invalid customer TIN',
  '891': 'An error occurred while Request URL is created',
  '899': 'An error regarding Client occurred',
  '900': 'There is no Header information',
  '901': 'It is not valid device',
  '902': 'This device is installed',
  '903': 'Only VSDC device can be verified',
  '910': 'Request parameter error',
  '911': 'There is no request full text',
  '912': 'Request Method error',
  '921': 'Sales data that declared cannot be received',
  '922': 'Sales invoice data can be received after receiving the sales data',
  '990': 'Exceeded the maximum number of views',
  '991': 'An error occurred while registering',
  '992': 'An error occurred while modifying',
  '993': 'An error occurred while deleting',
  '994': 'There is duplicated data',
  '995': 'There is no downloaded file',
  '999': 'An unknown error occurred',
};

/** Fixture data counts as registered at this time: a sync with a later lastReqDt gets 001. */
const FIXTURE_REG_DT = '20261201000000';

export type SimulatorOptions = {
  /** Clock (Africa/Kigali formatting is applied to it). */
  now?: () => Date;
  /** Reject business calls from a tin/bhfId whose device was not initialized (901). Default true. */
  requireInitializedDevice?: boolean;
  /** JSON file to keep device state across restarts (written after every state change). */
  stateFile?: string;
};

type Scenario = {
  path: string;
  mode: 'result' | 'delay' | 'down' | 'lose-response';
  resultCd?: string;
  delayMs?: number;
  remaining: number;
};

type SignedSale = { hash: string; response: Record<string, unknown> };

type DeviceState = {
  tin: string;
  bhfId: string;
  dvcSrlNo: string;
  dvcId: string;
  sdcId: string;
  mrcNo: string;
  counters: Record<string, number>;
  totalReceipts: number;
  sales: Map<number, SignedSale>;
  purchaseCodesUsed: Set<string>;
  items: Map<string, Record<string, unknown> & { regDt: string }>;
  compositions: Record<string, unknown>[];
  customers: Map<string, Record<string, unknown>>;
  users: Map<string, Record<string, unknown>>;
  insurances: Map<string, Record<string, unknown>>;
  purchases: Map<number, SignedSale>;
  importStatus: Map<string, string>;
  stockMovements: Map<number, { hash: string; body: Record<string, unknown> }>;
  stockMaster: Map<string, number>;
};

export type SimulatorRequest = { at: string; path: string; body: Record<string, unknown>; resultCd: string | null };

function kigaliStamp(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${value.year}${value.month}${value.day}${value.hour}${value.minute}${value.second}`;
}

/** JSON with object keys sorted, so two requests with the same content compare equal whatever their key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const hashOf = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');

/** Synthetic uppercase base-32 string of `length` characters derived from `seed`. */
function synthetic(seed: string, length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const digest = createHash('sha256').update(seed).digest();
  let out = '';
  for (let i = 0; out.length < length; i += 1) out += alphabet[digest[i % digest.length]! % 32];
  return out;
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const headerSchema = z.object({
  tin: z.string().regex(/^\d{9}$/, 'tin must be 9 digits'),
  bhfId: z.string().regex(/^\d{2}$/, 'bhfId must be 2 digits'),
});

const saleItemSchema = z
  .object({
    itemSeq: z.number().int().positive(),
    itemCd: z.string().min(1),
    itemNm: z.string().min(1),
    qty: z.number().positive(),
    prc: z.number().nonnegative(),
    taxTyCd: z.enum(['A', 'B', 'C', 'D']),
    taxblAmt: z.number(),
    taxAmt: z.number(),
    totAmt: z.number(),
  })
  .passthrough();

const saleSchema = headerSchema
  .extend({
    invcNo: z.number().int().positive(),
    orgInvcNo: z.number().int().nonnegative(),
    custTin: z.string().regex(/^\d{9}$/).nullish(),
    prcOrdCd: z.string().nullish(),
    salesTyCd: z.enum(['N', 'C', 'T', 'P']),
    rcptTyCd: z.enum(['S', 'R']),
    pmtTyCd: z.string().regex(/^\d{2}$/),
    salesSttsCd: z.string(),
    cfmDt: z.string().regex(/^\d{14}$/),
    salesDt: z.string().regex(/^\d{8}$/),
    totItemCnt: z.number().int().positive(),
    taxblAmtA: z.number(),
    taxblAmtB: z.number(),
    taxblAmtC: z.number(),
    taxblAmtD: z.number(),
    taxRtA: z.number(),
    taxRtB: z.number(),
    taxRtC: z.number(),
    taxRtD: z.number(),
    taxAmtA: z.number(),
    taxAmtB: z.number(),
    taxAmtC: z.number(),
    taxAmtD: z.number(),
    totTaxblAmt: z.number(),
    totTaxAmt: z.number(),
    totAmt: z.number(),
    itemList: z.array(saleItemSchema).min(1),
  })
  .passthrough();

/** Arithmetic checks a VSDC would refuse (ASSUMPTION: the exact checks of the real VSDC are not published). */
function saleProblems(sale: z.infer<typeof saleSchema>): string[] {
  const problems: string[] = [];
  if (sale.totItemCnt !== sale.itemList.length) problems.push('totItemCnt does not match itemList');
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  const items = sale.itemList.reduce((sum, item) => sum + item.totAmt, 0);
  if (!near(items, sale.totAmt)) problems.push('itemList totAmt does not add up to totAmt');
  for (const type of ['A', 'B', 'C', 'D'] as const) {
    const taxable = sale[`taxblAmt${type}`];
    const rate = sale[`taxRt${type}`];
    const tax = sale[`taxAmt${type}`];
    const lines = sale.itemList.filter((item) => item.taxTyCd === type).reduce((sum, item) => sum + item.taxblAmt, 0);
    if (!near(lines, taxable)) problems.push(`taxblAmt${type} does not match its items`);
    if (!near(round2((taxable * rate) / (100 + rate)), tax)) problems.push(`taxAmt${type} is not taxblAmt${type} × rate / (100 + rate)`);
  }
  const taxable = sale.taxblAmtA + sale.taxblAmtB + sale.taxblAmtC + sale.taxblAmtD;
  const tax = sale.taxAmtA + sale.taxAmtB + sale.taxAmtC + sale.taxAmtD;
  if (!near(taxable, sale.totTaxblAmt)) problems.push('totTaxblAmt does not add up');
  if (!near(tax, sale.totTaxAmt)) problems.push('totTaxAmt does not add up');
  if (sale.rcptTyCd === 'R' && sale.orgInvcNo <= 0) problems.push('a refund needs orgInvcNo');
  return problems;
}

const MAP_FIELDS = ['sales', 'items', 'customers', 'users', 'insurances', 'purchases', 'importStatus', 'stockMovements', 'stockMaster'] as const;

function serializeDevices(devices: Map<string, DeviceState>): string {
  return JSON.stringify(
    [...devices.values()].map((device) => ({
      ...device,
      purchaseCodesUsed: [...device.purchaseCodesUsed],
      ...Object.fromEntries(MAP_FIELDS.map((field) => [field, [...(device[field] as Map<unknown, unknown>).entries()]])),
    })),
  );
}

function deserializeDevices(text: string): Map<string, DeviceState> {
  const rows = JSON.parse(text) as Record<string, unknown>[];
  const devices = new Map<string, DeviceState>();
  for (const row of rows) {
    const device = {
      ...row,
      purchaseCodesUsed: new Set(row.purchaseCodesUsed as string[]),
      ...Object.fromEntries(MAP_FIELDS.map((field) => [field, new Map(row[field] as [unknown, unknown][])])),
    } as unknown as DeviceState;
    devices.set(`${device.tin}:${device.bhfId}`, device);
  }
  return devices;
}

export function createVsdcMockApp(options: SimulatorOptions = {}): Express {
  const clock = options.now ?? (() => new Date());
  const strictDevices = options.requireInitializedDevice ?? true;
  const devices = options.stateFile && existsSync(options.stateFile) ? deserializeDevices(readFileSync(options.stateFile, 'utf8')) : new Map<string, DeviceState>();
  const persist = () => {
    if (options.stateFile) writeFileSync(options.stateFile, serializeDevices(devices));
  };
  const requests: SimulatorRequest[] = [];
  let scenarios: Scenario[] = [];

  const deviceKey = (tin: string, bhfId: string) => `${tin}:${bhfId}`;
  const envelope = (resultCd: string, data: unknown = null, resultMsg?: string) => ({
    resultCd,
    resultMsg: resultMsg ?? MESSAGES[resultCd] ?? 'Simulated VSDC result',
    resultDt: kigaliStamp(clock()),
    data,
  });

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok', mode: 'vsdc-simulator', synthetic: true }));

  /* ---------- inspection and control ---------- */
  app.get(['/__sim/requests', '/__requests'], (req, res) => {
    const path = typeof req.query.path === 'string' ? req.query.path : null;
    res.json(path ? requests.filter((row) => row.path === path) : requests);
  });
  app.delete(['/__sim/requests', '/__requests'], (_req, res) => {
    requests.length = 0;
    res.status(204).end();
  });
  app.get('/__sim/state', (_req, res) => {
    res.json(
      [...devices.values()].map((device) => ({
        tin: device.tin,
        bhfId: device.bhfId,
        dvcSrlNo: device.dvcSrlNo,
        sdcId: device.sdcId,
        mrcNo: device.mrcNo,
        counters: device.counters,
        totalReceipts: device.totalReceipts,
        sales: [...device.sales.keys()],
        items: [...device.items.keys()],
        customers: [...device.customers.keys()],
        users: [...device.users.keys()],
        purchases: [...device.purchases.keys()],
        importStatus: Object.fromEntries(device.importStatus),
        stockMovements: [...device.stockMovements.keys()],
        stockMaster: Object.fromEntries(device.stockMaster),
      })),
    );
  });
  app.post('/__sim/reset', (_req, res) => {
    devices.clear();
    requests.length = 0;
    scenarios = [];
    persist();
    res.status(204).end();
  });
  const scenarioSchema = z.object({
    path: z.string().default('*'),
    mode: z.enum(['result', 'delay', 'down', 'lose-response']),
    resultCd: z.string().regex(/^\d{3}$/).optional(),
    delayMs: z.number().int().positive().optional(),
    times: z.number().int().positive().default(1),
  });
  app.post('/__sim/scenarios', (req, res) => {
    const parsed = scenarioSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
    scenarios.push({ ...parsed.data, remaining: parsed.data.times });
    return res.status(201).json(scenarios);
  });
  app.delete('/__sim/scenarios', (_req, res) => {
    scenarios = [];
    res.status(204).end();
  });

  /* ---------- request pipeline: record, apply scenario, validate header, run handler ---------- */
  type Handler = (body: Record<string, unknown>, device: DeviceState | null) => { resultCd: string; data?: unknown; message?: string };

  function scenarioFor(req: Request): Omit<Scenario, 'remaining'> | null {
    if (req.header('x-mock-down')) return { path: req.path, mode: 'down' };
    if (req.header('x-mock-lose-response')) return { path: req.path, mode: 'lose-response' };
    if (req.header('x-mock-result')) return { path: req.path, mode: 'result', resultCd: req.header('x-mock-result') };
    if (req.header('x-mock-delay')) return { path: req.path, mode: 'delay', delayMs: Number(req.header('x-mock-delay')) };
    const index = scenarios.findIndex((row) => row.path === '*' || row.path === req.path);
    if (index < 0) return null;
    const found = scenarios[index]!;
    found.remaining -= 1;
    if (found.remaining <= 0) scenarios.splice(index, 1);
    return found;
  }

  function endpoint(path: string, handler: Handler, options: { needsDevice?: boolean } = {}) {
    app.post(path, async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const record: SimulatorRequest = { at: new Date().toISOString(), path, body, resultCd: null };
      requests.push(record);
      const scenario = scenarioFor(req);
      if (scenario?.mode === 'down') return req.socket.destroy();
      if (scenario?.mode === 'delay') await new Promise((resolve) => setTimeout(resolve, scenario.delayMs ?? 15_000));
      if (scenario?.mode === 'result') {
        record.resultCd = scenario.resultCd ?? '999';
        return res.json(envelope(record.resultCd));
      }
      const header = headerSchema.safeParse(body);
      let result: ReturnType<Handler>;
      if (!header.success) {
        result = { resultCd: '910', message: header.error.issues.map((issue) => issue.message).join('; ') };
      } else {
        const device = devices.get(deviceKey(header.data.tin, header.data.bhfId)) ?? null;
        if ((options.needsDevice ?? true) && strictDevices && !device) result = { resultCd: '901' };
        else result = handler(body, device);
      }
      record.resultCd = result.resultCd;
      persist();
      if (scenario?.mode === 'lose-response') return req.socket.destroy();
      return res.json(envelope(result.resultCd, result.data ?? null, result.message));
    });
  }

  const lastReqDtOf = (body: Record<string, unknown>) => (typeof body.lastReqDt === 'string' ? body.lastReqDt : '00000000000000');
  /** List answers: 001 when nothing is newer than lastReqDt (ASSUMPTION: fixtures count as registered at FIXTURE_REG_DT). */
  const listAnswer = (body: Record<string, unknown>, key: string, rows: unknown[]) =>
    rows.length === 0 || lastReqDtOf(body) >= FIXTURE_REG_DT ? { resultCd: '001' } : { resultCd: '000', data: { [key]: rows } };

  /* ---------- 1. initialization ---------- */
  endpoint(
    '/initializer/selectInitInfo',
    (body) => {
      const parsed = z.object({ tin: z.string(), bhfId: z.string(), dvcSrlNo: z.string().min(1) }).safeParse(body);
      if (!parsed.success) return { resultCd: '910' };
      const { tin, bhfId, dvcSrlNo } = parsed.data;
      const key = deviceKey(tin, bhfId);
      let device = devices.get(key);
      // ASSUMPTION: re-initializing the same serial answers its stored info; another serial is 902.
      if (device && device.dvcSrlNo !== dvcSrlNo) return { resultCd: '902' };
      if (!device) {
        const sequence = String(devices.size + 1).padStart(6, '0');
        device = {
          tin,
          bhfId,
          dvcSrlNo,
          dvcId: `9990000${tin.slice(-6)}${bhfId}`.slice(0, 16),
          sdcId: `SDC${sequence.slice(-3)}${sequence}`.slice(0, 12),
          mrcNo: `WIS${sequence.padStart(8, '0')}`,
          counters: {},
          totalReceipts: 0,
          sales: new Map(),
          purchaseCodesUsed: new Set(),
          items: new Map(),
          compositions: [],
          customers: new Map(),
          users: new Map(),
          insurances: new Map(),
          purchases: new Map(),
          importStatus: new Map(),
          stockMovements: new Map(),
          stockMaster: new Map(),
        };
        devices.set(key, device);
      }
      const lastSale = Math.max(0, ...device.sales.keys());
      return {
        resultCd: '000',
        data: {
          info: {
            tin,
            taxprNm: 'SIMULATED TAXPAYER LTD',
            bhfId,
            bhfNm: bhfId === '00' ? 'Headquarter' : `Branch ${bhfId}`,
            bhfOpenDt: '20260101',
            prvncNm: 'KIGALI CITY',
            dstrtNm: 'GASABO',
            sctrNm: 'REMERA',
            locDesc: 'KN 5 St.',
            hqYn: bhfId === '00' ? 'Y' : 'N',
            mgrNm: 'Simulator Manager',
            mgrTelNo: '0780000000',
            mgrEmail: 'manager@example.test',
            dvcId: device.dvcId,
            sdcId: device.sdcId,
            mrcNo: device.mrcNo,
            lastSaleInvcNo: lastSale,
            lastPchsInvcNo: Math.max(0, ...device.purchases.keys()),
            lastSaleRcptNo: device.totalReceipts,
            lastInvcNo: lastSale,
          },
        },
      };
    },
    { needsDevice: false },
  );

  /* ---------- 2–6. reference data ---------- */
  endpoint('/code/selectCodes', (body) =>
    listAnswer(
      body,
      'clsList',
      CODE_CLASSES_FIXTURE.map((cls) => ({
        cdCls: cls.cdCls,
        cdClsNm: cls.cdClsNm,
        cdClsDesc: null,
        useYn: 'Y',
        userDfnNm1: null,
        userDfnNm2: null,
        userDfnNm3: null,
        dtlList: cls.codes.map(([cd, cdNm], index) => ({
          cd,
          cdNm,
          cdDesc: null,
          useYn: 'Y',
          srtOrd: index + 1,
          userDfnCd1: cls.cdCls === '04' ? ({ A: '0', B: '18', C: '0', D: '0' } as Record<string, string>)[cd] ?? null : null,
          userDfnCd2: null,
          userDfnCd3: null,
        })),
      })),
    ),
  );
  endpoint('/itemClass/selectItemsClass', (body) => listAnswer(body, 'itemClsList', ITEM_CLASSES_FIXTURE));
  endpoint('/customers/selectCustomer', (body) => {
    const tin = typeof body.custmTin === 'string' ? body.custmTin : '';
    if (!/^\d{9}$/.test(tin)) return { resultCd: '910', message: 'custmTin must be 9 digits' };
    const found = TAXPAYERS_FIXTURE.filter((row) => row.tin === tin);
    return found.length ? { resultCd: '000', data: { custList: found } } : { resultCd: '001' };
  });
  endpoint('/branches/selectBranches', (body) => listAnswer(body, 'bhfList', branchesFixture(String(body.tin))));
  endpoint('/notices/selectNotices', (body) => listAnswer(body, 'noticeList', NOTICES_FIXTURE));

  /* ---------- 7–9. branch backups ---------- */
  endpoint('/branches/saveBrancheCustomers', (body, device) => {
    if (typeof body.custTin !== 'string' || !/^\d{9}$/.test(body.custTin)) return { resultCd: '910', message: 'custTin must be 9 digits' };
    device?.customers.set(String(body.custNo ?? body.custTin), body);
    return { resultCd: '000' };
  });
  endpoint('/branches/saveBrancheUsers', (body, device) => {
    if (typeof body.userId !== 'string' || body.userId.length === 0 || body.userId.length > 20) return { resultCd: '910', message: 'userId is required (at most 20 characters)' };
    device?.users.set(body.userId, body);
    return { resultCd: '000' };
  });
  endpoint('/branches/saveBrancheInsurances', (body, device) => {
    if (typeof body.isrccCd !== 'string' || body.isrccCd.length === 0) return { resultCd: '910', message: 'isrccCd is required' };
    device?.insurances.set(body.isrccCd, body);
    return { resultCd: '000' };
  });

  /* ---------- 10–12. items ---------- */
  endpoint('/items/saveItems', (body, device) => {
    const itemCd = typeof body.itemCd === 'string' ? body.itemCd : '';
    if (!/^[A-Z]{2}\d[A-Z]{2}[A-Z]{1,2}\d{7}$/.test(itemCd)) return { resultCd: '910', message: 'itemCd format is invalid' };
    if (!ITEM_CLASSES_FIXTURE.some((row) => row.itemClsCd === body.itemClsCd) && !/^\d{10}$/.test(String(body.itemClsCd))) {
      return { resultCd: '910', message: 'itemClsCd is invalid' };
    }
    device?.items.set(itemCd, { ...body, regDt: kigaliStamp(clock()) });
    return { resultCd: '000' };
  });
  endpoint('/items/selectItems', (body, device) => {
    const since = lastReqDtOf(body);
    const rows = [...(device?.items.values() ?? [])]
      .filter((item) => item.regDt > since)
      .map(({ regDt: _regDt, tin, bhfId, regrNm: _a, regrId: _b, modrNm: _c, modrId: _d, ...item }) => ({ ...item, tin, regBhfId: bhfId, rraModYn: 'N' }));
    return rows.length ? { resultCd: '000', data: { itemList: rows } } : { resultCd: '001' };
  });
  endpoint('/items/saveItemComposition', (body, device) => {
    if (typeof body.itemCd !== 'string' || typeof body.cpstItemCd !== 'string') return { resultCd: '910', message: 'itemCd and cpstItemCd are required' };
    device?.compositions.push(body);
    return { resultCd: '000' };
  });

  /* ---------- 13–14. imports ---------- */
  endpoint('/imports/selectImportItems', (body, device) =>
    listAnswer(
      body,
      'itemList',
      importItemsFixture().map((row) => ({ ...row, imptItemsttsCd: device?.importStatus.get(`${row.taskCd}:${row.dclDe}:${row.itemSeq}`) ?? row.imptItemsttsCd })),
    ),
  );
  endpoint('/imports/updateImportItems', (body, device) => {
    const key = `${String(body.taskCd)}:${String(body.dclDe)}:${String(body.itemSeq)}`;
    if (!importItemsFixture().some((row) => `${row.taskCd}:${row.dclDe}:${row.itemSeq}` === key)) return { resultCd: '910', message: 'Unknown import item' };
    if (body.imptItemSttsCd !== '3' && body.imptItemSttsCd !== '4') return { resultCd: '910', message: 'imptItemSttsCd must be 3 or 4' };
    const current = device?.importStatus.get(key);
    // ASSUMPTION: changing an already approved or cancelled import is refused as duplicate data.
    if (current && current !== body.imptItemSttsCd) return { resultCd: '994' };
    device?.importStatus.set(key, body.imptItemSttsCd);
    return { resultCd: '000' };
  });

  /* ---------- 15. sales (every receipt type) ---------- */
  endpoint('/trnsSales/saveSales', (body, device) => {
    const parsed = saleSchema.safeParse(body);
    if (!parsed.success) return { resultCd: '910', message: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') };
    const sale = parsed.data;
    const problems = saleProblems(sale);
    if (problems.length) return { resultCd: '910', message: problems.join('; ') };
    if (!device) return { resultCd: '901' };

    const hash = hashOf({ ...body, receipt: undefined });
    const previous = device.sales.get(sale.invcNo);
    // ASSUMPTION: the same invoice sent again unchanged gets its stored signature back (so a CIS can recover
    // a lost response); a different invoice with a used invcNo is duplicate data.
    if (previous) return previous.hash === hash ? { resultCd: '000', data: previous.response } : { resultCd: '994' };

    if (sale.custTin) {
      const taxpayer = TAXPAYERS_FIXTURE.find((row) => row.tin === sale.custTin);
      if (taxpayer?.taxprSttsCd === 'D') return { resultCd: '884' };
    }
    const isNormalSale = sale.salesTyCd === 'N' && sale.rcptTyCd === 'S';
    if (isNormalSale && sale.custTin) {
      if (!sale.prcOrdCd) return { resultCd: '881' };
      if (!/^[A-Za-z0-9]{6}$/.test(sale.prcOrdCd)) return { resultCd: '882' };
      const used = `${sale.custTin}:${sale.prcOrdCd}`;
      if (device.purchaseCodesUsed.has(used)) return { resultCd: '883' };
      device.purchaseCodesUsed.add(used);
    }

    const label = `${sale.salesTyCd}${sale.rcptTyCd}`;
    device.counters[label] = (device.counters[label] ?? 0) + 1;
    device.totalReceipts += 1;
    const seed = `${device.tin}:${device.bhfId}:${sale.invcNo}:${hash}`;
    // Every receipt type is signed; the CIS leaves the signature off TS/TR/PS printouts.
    const response = {
      rcptNo: device.counters[label],
      intrlData: synthetic(`intrl:${seed}`, 26),
      rcptSign: synthetic(`sign:${seed}`, 16),
      totRcptNo: device.totalReceipts,
      vsdcRcptPbctDate: kigaliStamp(clock()),
      sdcId: device.sdcId,
      mrcNo: device.mrcNo,
    };
    device.sales.set(sale.invcNo, { hash, response });
    return { resultCd: '000', data: response };
  });

  /* ---------- 16–17. purchases ---------- */
  endpoint('/trnsPurchase/selectTrnsPurchaseSales', (body) => listAnswer(body, 'saleList', incomingPurchasesFixture()));
  endpoint('/trnsPurchase/savePurchases', (body, device) => {
    const invcNo = typeof body.invcNo === 'number' ? body.invcNo : NaN;
    if (!Number.isInteger(invcNo) || invcNo <= 0) return { resultCd: '910', message: 'invcNo must be a positive integer' };
    if (!Array.isArray(body.itemList) || body.itemList.length === 0) return { resultCd: '910', message: 'itemList is required' };
    if (body.rcptTyCd !== 'P' && body.rcptTyCd !== 'R') return { resultCd: '910', message: 'rcptTyCd must be P or R' };
    const hash = hashOf(body);
    const previous = device?.purchases.get(invcNo);
    if (previous) return previous.hash === hash ? { resultCd: '000' } : { resultCd: '994' };
    device?.purchases.set(invcNo, { hash, response: {} });
    return { resultCd: '000' };
  });

  /* ---------- 18–20. stock ---------- */
  endpoint('/stock/selectStockItems', (body) => {
    const tin = String(body.tin);
    const bhfId = String(body.bhfId);
    // Stock movements other branches of the same TIN sent to this one (transfers, sarTyCd 13).
    const incoming = [...devices.values()]
      .filter((device) => device.tin === tin && device.bhfId !== bhfId)
      .flatMap((device) =>
        [...device.stockMovements.values()]
          .map((row) => row.body)
          .filter((row) => row.custTin === tin && row.custBhfId === bhfId)
          .map((row) => ({ ...row, custTin: device.tin, custBhfId: device.bhfId })),
      );
    return incoming.length ? { resultCd: '000', data: { stockList: incoming } } : { resultCd: '001' };
  });
  endpoint('/stock/saveStockItems', (body, device) => {
    const sarNo = typeof body.sarNo === 'number' ? body.sarNo : NaN;
    if (!Number.isInteger(sarNo) || sarNo <= 0) return { resultCd: '910', message: 'sarNo must be a positive integer' };
    if (typeof body.sarTyCd !== 'string' || !/^(0[1-6]|1[1-6])$/.test(body.sarTyCd)) return { resultCd: '910', message: 'sarTyCd is invalid' };
    if (!Array.isArray(body.itemList) || body.itemList.length === 0) return { resultCd: '910', message: 'itemList is required' };
    const hash = hashOf(body);
    const previous = device?.stockMovements.get(sarNo);
    if (previous) return previous.hash === hash ? { resultCd: '000' } : { resultCd: '994' };
    device?.stockMovements.set(sarNo, { hash, body });
    return { resultCd: '000' };
  });
  endpoint('/stockMaster/saveStockMaster', (body, device) => {
    if (typeof body.itemCd !== 'string' || typeof body.rsdQty !== 'number') return { resultCd: '910', message: 'itemCd and rsdQty are required' };
    device?.stockMaster.set(body.itemCd, body.rsdQty);
    return { resultCd: '000' };
  });

  app.use((req, res) => res.status(404).json(envelope('912', null, `Endpoint ${req.method} ${req.path} is not served by the simulator`)));
  return app;
}

/** The 20 VSDC endpoints the simulator serves (the CIS's typed client covers the same list). */
export const SIMULATED_ENDPOINTS = [
  '/initializer/selectInitInfo',
  '/code/selectCodes',
  '/itemClass/selectItemsClass',
  '/customers/selectCustomer',
  '/branches/selectBranches',
  '/notices/selectNotices',
  '/branches/saveBrancheCustomers',
  '/branches/saveBrancheUsers',
  '/branches/saveBrancheInsurances',
  '/items/saveItems',
  '/items/selectItems',
  '/items/saveItemComposition',
  '/imports/selectImportItems',
  '/imports/updateImportItems',
  '/trnsSales/saveSales',
  '/trnsPurchase/selectTrnsPurchaseSales',
  '/trnsPurchase/savePurchases',
  '/stock/selectStockItems',
  '/stock/saveStockItems',
  '/stockMaster/saveStockMaster',
] as const;
