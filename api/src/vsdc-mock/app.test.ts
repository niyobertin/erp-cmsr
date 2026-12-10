import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SIMULATED_ENDPOINTS, createVsdcMockApp } from './app.js';

const TIN = '999991130';
const header = { tin: TIN, bhfId: '00' };
let app: ReturnType<typeof createVsdcMockApp>;

const post = (path: string, body: Record<string, unknown> = {}) => request(app).post(path).send({ ...header, ...body });
const init = () => post('/initializer/selectInitInfo', { dvcSrlNo: 'dvc-sim-1' }).expect(200);

/** A consistent NS of one item at 1,180 VAT-inclusive (B 18 %). */
function sale(invcNo: number, overrides: Record<string, unknown> = {}) {
  return {
    invcNo, orgInvcNo: 0, custTin: null, prcOrdCd: null, custNm: null, salesTyCd: 'N', rcptTyCd: 'S', pmtTyCd: '01',
    salesSttsCd: '02', cfmDt: '20261210100000', salesDt: '20261210', stockRlsDt: null, cnclReqDt: null, cnclDt: null,
    rfdDt: null, rfdRsnCd: null, totItemCnt: 1,
    taxblAmtA: 0, taxblAmtB: 1180, taxblAmtC: 0, taxblAmtD: 0, taxRtA: 0, taxRtB: 18, taxRtC: 0, taxRtD: 0,
    taxAmtA: 0, taxAmtB: 180, taxAmtC: 0, taxAmtD: 0, totTaxblAmt: 1180, totTaxAmt: 180, totAmt: 1180,
    prchrAcptcYn: 'N', remark: null, regrId: 'admin', regrNm: 'Admin', modrId: 'admin', modrNm: 'Admin',
    receipt: { custTin: null, custMblNo: null, rptNo: 1, trdeNm: 'SIM LTD', adrs: 'KN 1 St.', topMsg: null, btmMsg: null, prchrAcptcYn: 'N' },
    itemList: [{ itemSeq: 1, itemCd: 'RW2NTU0000001', itemClsCd: '5059690800', itemNm: 'Juice', bcd: null, pkgUnitCd: 'NT', pkg: 1, qtyUnitCd: 'U', qty: 1, prc: 1180, splyAmt: 1180, dcRt: 0, dcAmt: 0, isrccCd: null, isrccNm: null, isrcRt: null, isrcAmt: null, taxTyCd: 'B', taxblAmt: 1180, taxAmt: 180, totAmt: 1180 }],
    ...overrides,
  };
}

beforeEach(() => {
  app = createVsdcMockApp({ now: () => new Date('2026-12-10T08:00:00Z') });
});

describe('VSDC simulator: devices and envelope', () => {
  it('initializes a device, answers again for the same serial and refuses another serial (902)', async () => {
    const first = await init();
    expect(first.body).toMatchObject({ resultCd: '000', resultDt: '20261210100000', data: { info: { tin: TIN, bhfId: '00', lastSaleInvcNo: 0 } } });
    expect(first.body.data.info.sdcId).toMatch(/^SDC\d{9}$/);
    expect((await init()).body.data.info.sdcId).toBe(first.body.data.info.sdcId);
    expect((await post('/initializer/selectInitInfo', { dvcSrlNo: 'other' })).body.resultCd).toBe('902');
  });

  it('refuses business calls before initialization (901) and malformed headers (910)', async () => {
    expect((await post('/code/selectCodes', { lastReqDt: '20200101000000' })).body.resultCd).toBe('901');
    await init();
    expect((await request(app).post('/code/selectCodes').send({ tin: '12', bhfId: '00' })).body.resultCd).toBe('910');
  });

  it('serves every endpoint of the typed client with the VSDC envelope', async () => {
    await init();
    expect(SIMULATED_ENDPOINTS).toHaveLength(20);
    for (const path of SIMULATED_ENDPOINTS) {
      const response = await post(path, { lastReqDt: '20200101000000', dvcSrlNo: 'dvc-sim-1' }).expect(200);
      expect(Object.keys(response.body).sort()).toEqual(['data', 'resultCd', 'resultDt', 'resultMsg']);
      expect(response.body.resultCd).toMatch(/^\d{3}$/);
    }
    expect((await post('/nothing/here')).status).toBe(404);
  });
});

describe('VSDC simulator: reference data', () => {
  beforeEach(init);

  it('returns code classes, item classes, notices and branches in spec shape, and 001 when nothing is newer', async () => {
    const codes = await post('/code/selectCodes', { lastReqDt: '20200101000000' });
    expect(codes.body.resultCd).toBe('000');
    const tax = codes.body.data.clsList.find((cls: { cdCls: string }) => cls.cdCls === '04');
    expect(tax.dtlList.map((code: { cd: string }) => code.cd)).toEqual(['A', 'B', 'C', 'D']);
    expect(tax.dtlList[1]).toMatchObject({ cdNm: 'B-18.00%', userDfnCd1: '18', useYn: 'Y' });
    expect((await post('/code/selectCodes', { lastReqDt: '20261210000000' })).body).toMatchObject({ resultCd: '001', data: null });
    expect((await post('/itemClass/selectItemsClass', { lastReqDt: '20200101000000' })).body.data.itemClsList[0]).toHaveProperty('itemClsCd');
    expect((await post('/notices/selectNotices', { lastReqDt: '20200101000000' })).body.data.noticeList[0]).toHaveProperty('noticeNo', 1);
    const branches = await post('/branches/selectBranches', { lastReqDt: '20200101000000' });
    expect(branches.body.data.bhfList.map((row: { bhfId: string; hqYn: string }) => `${row.bhfId}${row.hqYn}`)).toEqual(['00Y', '01N']);
  });

  it('looks up taxpayers by TIN (001 when unknown)', async () => {
    expect((await post('/customers/selectCustomer', { custmTin: '100600570' })).body.data.custList[0]).toMatchObject({ taxprNm: 'SYNTHETIC BUYER LTD', taxprSttsCd: 'A' });
    expect((await post('/customers/selectCustomer', { custmTin: '123456789' })).body.resultCd).toBe('001');
  });
});

describe('VSDC simulator: sales', () => {
  beforeEach(init);

  it('counts receipts per type and in total, and signs every type with synthetic data', async () => {
    const ns1 = await post('/trnsSales/saveSales', sale(1));
    const ts1 = await post('/trnsSales/saveSales', sale(2, { salesTyCd: 'T' }));
    const ns2 = await post('/trnsSales/saveSales', sale(3));
    const nr1 = await post('/trnsSales/saveSales', sale(4, { rcptTyCd: 'R', orgInvcNo: 1, salesSttsCd: '05' }));
    expect([ns1, ts1, ns2, nr1].map((r) => `${r.body.data.rcptNo}/${r.body.data.totRcptNo}`)).toEqual(['1/1', '1/2', '2/3', '1/4']);
    expect(ns1.body.data.intrlData).toMatch(/^[A-Z2-7]{26}$/);
    expect(ns1.body.data.rcptSign).toMatch(/^[A-Z2-7]{16}$/);
    expect(ts1.body.data.rcptSign).toMatch(/^[A-Z2-7]{16}$/);
    const state = (await request(app).get('/__sim/state')).body[0];
    expect(state.counters).toEqual({ NS: 2, TS: 1, NR: 1 });
    expect((await init()).body.data.info.lastSaleInvcNo).toBe(4);
  });

  it('returns the stored signature for the same invoice sent again (lost response) and 994 for a different one', async () => {
    const first = await post('/trnsSales/saveSales', sale(7));
    const again = await post('/trnsSales/saveSales', sale(7));
    expect(again.body).toMatchObject({ resultCd: '000', data: first.body.data });
    const reordered = Object.fromEntries(Object.entries({ ...header, ...sale(7) }).reverse());
    expect((await request(app).post('/trnsSales/saveSales').send(reordered)).body).toMatchObject({ resultCd: '000', data: first.body.data });
    const changed = await post('/trnsSales/saveSales', sale(7, { pmtTyCd: '06' }));
    expect(changed.body.resultCd).toBe('994');
    expect((await request(app).get('/__sim/state')).body[0].totalReceipts).toBe(1);
  });

  it('refuses inconsistent totals (910) and applies the purchase code and TIN rules (881–884)', async () => {
    const wrongTax = await post('/trnsSales/saveSales', sale(1, { taxAmtB: 181, totTaxAmt: 181 }));
    expect(wrongTax.body.resultCd).toBe('910');
    expect(wrongTax.body.resultMsg).toContain('taxAmtB');
    expect((await post('/trnsSales/saveSales', sale(2, { custTin: '100600570' }))).body.resultCd).toBe('881');
    expect((await post('/trnsSales/saveSales', sale(3, { custTin: '100600570', prcOrdCd: 'BAD' }))).body.resultCd).toBe('882');
    expect((await post('/trnsSales/saveSales', sale(4, { custTin: '100600570', prcOrdCd: 'ABC123' }))).body.resultCd).toBe('000');
    expect((await post('/trnsSales/saveSales', sale(5, { custTin: '100600570', prcOrdCd: 'ABC123' }))).body.resultCd).toBe('883');
    expect((await post('/trnsSales/saveSales', sale(6, { custTin: '100600571', prcOrdCd: 'XYZ789' }))).body.resultCd).toBe('884');
  });
});

describe('VSDC simulator: items, purchases, imports and stock', () => {
  beforeEach(init);

  it('stores items and restores them through selectItems', async () => {
    await post('/items/saveItems', { itemCd: 'BAD' }).expect(200).expect((r) => expect(r.body.resultCd).toBe('910'));
    expect((await post('/items/saveItems', { itemCd: 'RW2NTU0000001', itemClsCd: '5059690800', itemNm: 'Juice', regrNm: 'a', regrId: 'a', modrNm: 'a', modrId: 'a' })).body.resultCd).toBe('000');
    const restored = await post('/items/selectItems', { lastReqDt: '20200101000000' });
    expect(restored.body.data.itemList).toEqual([expect.objectContaining({ itemCd: 'RW2NTU0000001', regBhfId: '00', rraModYn: 'N' })]);
    expect((await post('/items/selectItems', { lastReqDt: '20261210100000' })).body.resultCd).toBe('001');
  });

  it('lists incoming purchases and imports, saves purchases once and updates an import status once', async () => {
    expect((await post('/trnsPurchase/selectTrnsPurchaseSales', { lastReqDt: '20200101000000' })).body.data.saleList[0]).toMatchObject({ spplrTin: '999991111', spplrInvcNo: 2 });
    const purchase = { invcNo: 1, rcptTyCd: 'P', itemList: [{ itemSeq: 1 }] };
    expect((await post('/trnsPurchase/savePurchases', purchase)).body.resultCd).toBe('000');
    expect((await post('/trnsPurchase/savePurchases', purchase)).body.resultCd).toBe('000');
    expect((await post('/trnsPurchase/savePurchases', { ...purchase, rcptTyCd: 'R' })).body.resultCd).toBe('994');

    const imports = await post('/imports/selectImportItems', { lastReqDt: '20200101000000' });
    const item = imports.body.data.itemList[0];
    const key = { taskCd: item.taskCd, dclDe: item.dclDe, itemSeq: item.itemSeq };
    expect((await post('/imports/updateImportItems', { ...key, imptItemSttsCd: '3' })).body.resultCd).toBe('000');
    expect((await post('/imports/updateImportItems', { ...key, imptItemSttsCd: '4' })).body.resultCd).toBe('994');
    expect((await post('/imports/selectImportItems', { lastReqDt: '20200101000000' })).body.data.itemList[0].imptItemsttsCd).toBe('3');
  });

  it('records stock movements and remaining quantities, and shows transfers to the receiving branch', async () => {
    const movement = { sarNo: 1, sarTyCd: '13', custTin: TIN, custBhfId: '01', itemList: [{ itemSeq: 1, itemCd: 'RW2NTU0000001', qty: 2 }] };
    expect((await post('/stock/saveStockItems', movement)).body.resultCd).toBe('000');
    expect((await post('/stock/saveStockItems', { ...movement, sarTyCd: '11' })).body.resultCd).toBe('994');
    expect((await post('/stockMaster/saveStockMaster', { itemCd: 'RW2NTU0000001', rsdQty: 8 })).body.resultCd).toBe('000');
    expect((await request(app).get('/__sim/state')).body[0].stockMaster).toEqual({ RW2NTU0000001: 8 });

    await request(app).post('/initializer/selectInitInfo').send({ tin: TIN, bhfId: '01', dvcSrlNo: 'dvc-sim-2' });
    const incoming = await request(app).post('/stock/selectStockItems').send({ tin: TIN, bhfId: '01', lastReqDt: '20200101000000' });
    expect(incoming.body.data.stockList).toEqual([expect.objectContaining({ sarNo: 1, custBhfId: '00' })]);
  });
});

describe('VSDC simulator: failure scenarios and inspection', () => {
  beforeEach(init);

  it('forces a result code, closes the connection, or loses the response after processing', async () => {
    expect((await request(app).post('/trnsSales/saveSales').set('x-mock-result', '921').send({ ...header, ...sale(1) })).body).toMatchObject({ resultCd: '921', data: null });
    await expect(request(app).post('/trnsSales/saveSales').set('x-mock-down', '1').send({ ...header, ...sale(1) })).rejects.toThrow();
    expect((await request(app).get('/__sim/state')).body[0].totalReceipts).toBe(0);

    await request(app).post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'lose-response' }).expect(201);
    await expect(post('/trnsSales/saveSales', sale(1))).rejects.toThrow();
    expect((await request(app).get('/__sim/state')).body[0].totalReceipts).toBe(1); // the VSDC kept the sale
    expect((await post('/trnsSales/saveSales', sale(1))).body).toMatchObject({ resultCd: '000', data: { totRcptNo: 1 } });
  });

  it('applies a scenario to the next N calls only, records every request and resets', async () => {
    await request(app).post('/__sim/scenarios').send({ path: '/code/selectCodes', mode: 'result', resultCd: '999', times: 2 });
    const results = [];
    for (let i = 0; i < 3; i += 1) results.push((await post('/code/selectCodes', { lastReqDt: '20200101000000' })).body.resultCd);
    expect(results).toEqual(['999', '999', '000']);
    const recorded = await request(app).get('/__sim/requests?path=/code/selectCodes');
    expect(recorded.body.map((row: { resultCd: string }) => row.resultCd)).toEqual(['999', '999', '000']);
    await request(app).post('/__sim/reset').expect(204);
    expect((await request(app).get('/__requests')).body).toEqual([]);
    expect((await request(app).get('/__sim/state')).body).toEqual([]);
  });
});

describe('VSDC simulator: persistence', () => {
  it('keeps devices, counters and signed sales across restarts when given a state file', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const stateFile = join(mkdtempSync(join(tmpdir(), 'vsdc-sim-')), 'state.json');
    app = createVsdcMockApp({ stateFile });
    await init();
    const signed = await post('/trnsSales/saveSales', sale(1));
    app = createVsdcMockApp({ stateFile });
    expect((await post('/code/selectCodes', { lastReqDt: '20200101000000' })).body.resultCd).toBe('000');
    expect((await post('/trnsSales/saveSales', sale(1))).body.data).toEqual(signed.body.data);
    expect((await post('/trnsSales/saveSales', sale(2))).body.data).toMatchObject({ rcptNo: 2, totRcptNo: 2 });
  });
});
