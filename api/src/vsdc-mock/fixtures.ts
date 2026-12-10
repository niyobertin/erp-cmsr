/**
 * SYNTHETIC fixtures for the VSDC simulator. Shapes follow the RRA VSDC specification v1.0.5 (and the
 * samples quoted in the Jira issues); every TIN, name, signature and identifier here is made up and is
 * valid only against this simulator. Nothing in this file is RRA data.
 */

/** A code class as /code/selectCodes returns it (clsList[].dtlList[]). */
type CodeClassFixture = { cdCls: string; cdClsNm: string; codes: [cd: string, cdNm: string][] };

export const CODE_CLASSES_FIXTURE: CodeClassFixture[] = [
  { cdCls: '04', cdClsNm: 'Taxation Type', codes: [['A', 'A-EX'], ['B', 'B-18.00%'], ['C', 'C'], ['D', 'D']] },
  { cdCls: '05', cdClsNm: 'Country', codes: [['RW', 'RWANDA'], ['KE', 'KENYA'], ['UG', 'UGANDA'], ['TZ', 'TANZANIA'], ['BR', 'BRAZIL']] },
  { cdCls: '07', cdClsNm: 'Payment Type', codes: [['01', 'CASH'], ['02', 'CREDIT'], ['03', 'CASH/CREDIT'], ['04', 'BANK CHECK'], ['05', 'DEBIT&CREDIT CARD'], ['06', 'MOBILE MONEY'], ['07', 'OTHER']] },
  { cdCls: '10', cdClsNm: 'Quantity Unit', codes: [['U', 'Pieces/item [Number]'], ['KG', 'Kilo-Gramme'], ['L', 'Litre'], ['BX', 'Box']] },
  { cdCls: '11', cdClsNm: 'Transaction Progress', codes: [['01', 'Wait for Approval'], ['02', 'Approved'], ['03', 'Cancel Requested'], ['04', 'Canceled'], ['05', 'Refunded'], ['06', 'Transferred']] },
  {
    cdCls: '12',
    cdClsNm: 'Stock I/O Type',
    codes: [
      ['01', 'Import'], ['02', 'Purchase'], ['03', 'Return'], ['04', 'Stock Movement'], ['05', 'Processing'], ['06', 'Adjustment'],
      ['11', 'Sale'], ['12', 'Return'], ['13', 'Stock Movement'], ['14', 'Processing'], ['15', 'Discarding'], ['16', 'Adjustment'],
    ],
  },
  { cdCls: '14', cdClsNm: 'Transaction Type', codes: [['C', 'Copy'], ['N', 'Normal'], ['P', 'Proforma'], ['T', 'Training']] },
  { cdCls: '15', cdClsNm: 'Taxpayer Status', codes: [['A', 'Active'], ['D', 'Discarded']] },
  { cdCls: '17', cdClsNm: 'Packing Unit', codes: [['NT', 'NET'], ['BX', 'BOX'], ['BG', 'BAG'], ['CT', 'CARTON']] },
  { cdCls: '24', cdClsNm: 'Item Type', codes: [['1', 'Raw Material'], ['2', 'Finished Product'], ['3', 'Service']] },
  { cdCls: '26', cdClsNm: 'Import Item Status', codes: [['1', 'Unsent'], ['2', 'Waiting'], ['3', 'Approved'], ['4', 'Cancelled']] },
  { cdCls: '31', cdClsNm: 'Registration Type', codes: [['A', 'Automatic'], ['M', 'Manual']] },
  {
    cdCls: '32',
    cdClsNm: 'Refund Reason',
    codes: [['01', 'Missing Quantity'], ['02', 'Missed Item'], ['03', 'Damaged'], ['04', 'Wasted'], ['05', 'Raw Material Shortage'], ['06', 'Refund'], ['07', 'Wrong Customer TIN'], ['08', 'Wrong Customer name'], ['09', 'Wrong Amount/price'], ['10', 'Wrong Quantity'], ['11', 'Wrong Item(s)'], ['12', 'Wrong tax type'], ['13', 'Other reason']],
  },
  { cdCls: '33', cdClsNm: 'Currency', codes: [['RWF', 'Rwandan Franc'], ['USD', 'US Dollar'], ['EUR', 'Euro']] },
  { cdCls: '37', cdClsNm: 'Sales Receipt Type', codes: [['S', 'Sale'], ['R', 'Credit Note']] },
  { cdCls: '38', cdClsNm: 'Purchase Receipt Type', codes: [['P', 'Purchase'], ['R', 'Credit Note']] },
];

export const ITEM_CLASSES_FIXTURE = [
  { itemClsCd: '5059690800', itemClsNm: 'Beverages (synthetic)', itemClsLvl: 4, taxTyCd: 'B', mjrTgYn: 'N', useYn: 'Y' },
  { itemClsCd: '5022110801', itemClsNm: 'Canned food (synthetic)', itemClsLvl: 4, taxTyCd: 'B', mjrTgYn: 'N', useYn: 'Y' },
  { itemClsCd: '8111150000', itemClsNm: 'IT services (synthetic)', itemClsLvl: 4, taxTyCd: 'B', mjrTgYn: 'N', useYn: 'Y' },
  { itemClsCd: '5101150000', itemClsNm: 'Medicines (synthetic)', itemClsLvl: 4, taxTyCd: 'A', mjrTgYn: 'N', useYn: 'Y' },
];

/** Taxpayers /customers/selectCustomer knows (status A active, D discarded). */
export const TAXPAYERS_FIXTURE = [
  { tin: '100600570', taxprNm: 'SYNTHETIC BUYER LTD', taxprSttsCd: 'A', prvncNm: 'KIGALI CITY', dstrtNm: 'GASABO', sctrNm: 'REMERA', locDesc: 'KG 11 Ave' },
  { tin: '100600571', taxprNm: 'SYNTHETIC CLOSED LTD', taxprSttsCd: 'D', prvncNm: 'KIGALI CITY', dstrtNm: 'NYARUGENGE', sctrNm: 'NYARUGENGE', locDesc: 'KN 3 Rd' },
  { tin: '999991111', taxprNm: 'SYNTHETIC SUPPLIER LTD', taxprSttsCd: 'A', prvncNm: 'KIGALI CITY', dstrtNm: 'KICUKIRO', sctrNm: 'NIBOYE', locDesc: 'KK 15 Rd' },
];

export const NOTICES_FIXTURE = [
  { noticeNo: 1, title: 'Simulator notice', cont: 'This notice comes from the VSDC simulator (synthetic).', dtlUrl: null, regrNm: 'SIMULATOR', regDt: '20261201090000' },
];

/** Branches of a TIN for /branches/selectBranches (00 is the head office). */
export function branchesFixture(tin: string) {
  return [
    { tin, bhfId: '00', bhfNm: 'Headquarter', bhfSttsCd: '01', prvncNm: 'KIGALI CITY', dstrtNm: 'GASABO', sctrNm: 'REMERA', locDesc: 'KN 5 St.', mgrNm: 'Simulator Manager', mgrTelNo: '0780000000', mgrEmail: 'manager@example.test', hqYn: 'Y' },
    { tin, bhfId: '01', bhfNm: 'Branch 01', bhfSttsCd: '01', prvncNm: 'KIGALI CITY', dstrtNm: 'GASABO', sctrNm: 'KIMIRONKO', locDesc: 'KG 9 Ave', mgrNm: 'Simulator Manager', mgrTelNo: '0780000001', mgrEmail: 'branch@example.test', hqYn: 'N' },
  ];
}

/** Sales other taxpayers made to the TIN, for /trnsPurchase/selectTrnsPurchaseSales (CMSR-62 sample shape). */
export function incomingPurchasesFixture() {
  return [
    {
      spplrTin: '999991111', spplrNm: 'SYNTHETIC SUPPLIER LTD', spplrBhfId: '00', spplrInvcNo: 2, prcOrdCd: null,
      spplrSdcId: 'SDC007000001', spplrMrcNo: 'WIS01000101', rcptTyCd: 'S', pmtTyCd: '01',
      cfmDt: '2026-12-01 09:03:00', salesDt: '20261201', stockRlsDt: '2026-12-01 09:03:00',
      totItemCnt: 1, taxblAmtA: 0, taxblAmtB: 7000, taxblAmtC: 0, taxblAmtD: 0, taxRtA: 0, taxRtB: 18, taxRtC: 0, taxRtD: 0,
      taxAmtA: 0, taxAmtB: 1067.8, taxAmtC: 0, taxAmtD: 0, totTaxblAmt: 7000, totTaxAmt: 1067.8, totAmt: 7000, remark: null,
      itemList: [
        { itemSeq: 1, itemCd: 'RW1NTXU0000001', itemClsCd: '5059690800', itemNm: 'Synthetic juice', bcd: null, pkgUnitCd: 'NT', pkg: 2, qtyUnitCd: 'U', qty: 2, prc: 3500, splyAmt: 7000, dcRt: 0, dcAmt: 0, taxTyCd: 'B', taxblAmt: 7000, taxAmt: 1067.8, totAmt: 7000 },
      ],
    },
  ];
}

/** Customs declarations under the TIN, for /imports/selectImportItems (CMSR-66 sample shape). */
export function importItemsFixture() {
  return [
    {
      taskCd: '2239078', dclDe: '20261120', itemSeq: 1, dclNo: 'C3460-2026-SYNT', hsCd: '20055900000', itemNm: 'SYNTHETIC BAKED BEANS',
      imptItemsttsCd: '2', orgnNatCd: 'BR', exptNatCd: 'BR', pkg: 100, pkgUnitCd: null, qty: 1200, qtyUnitCd: 'KG',
      totWt: 1200, netWt: 1180, spplrNm: 'SYNTHETIC EXPORTER', agntNm: 'SYNTHETIC AGENT', invcFcurAmt: 2500, invcFcurCd: 'USD', invcFcurExcrt: 1300,
    },
  ];
}
