/**
 * VSDC (Virtual Sales Data Controller) Typed Request/Response Interfaces
 * RRA Specification v1.0.5
 *
 * Every endpoint uses POST with JSON body.
 * All bodies must contain: tin (9 chars), bhfId (2 chars).
 *
 * Common response envelope:
 *   { resultCd: string; resultMsg: string; resultDt: string; data: T | null }
 *
 * Result codes handled:
 *   000 - success
 *   001 - no search result (empty data, still update lastReqDt)
 *   881-884 - purchase code / customer TIN errors
 *   891-899 - client-side request problems
 *   900-912 - request/body/method errors
 *   921-922 - declared sales cannot be received
 *   990-995 - limits, duplicate, missing file
 *   999 - unknown error
 */

// import { resultCd } from './index.test.ts';

// ---------------------------------------------------------------------------
// Common types
// ---------------------------------------------------------------------------

/** Generic VSDC response envelope. */
export interface VsdcResponse<T = unknown> {
  resultCd: string;
  resultMsg: string;
  resultDt: string;
  data: T | null;
}

/** All VSDC result codes (union of known codes). */
export type VsdcResultCd =
  | '000'
  | '001'
  | '881'
  | '882'
  | '883'
  | '884'
  | '891'
  | '892'
  | '893'
  | '894'
  | '895'
  | '896'
  | '897'
  | '898'
  | '899'
  | '900'
  | '901'
  | '902'
  | '903'
  | '910'
  | '911'
  | '912'
  | '921'
  | '922'
  | '990'
  | '991'
  | '992'
  | '993'
  | '994'
  | '995'
  | '999';

// ---------------------------------------------------------------------------
// 1. /initializer/selectInitInfo  (device initialization)
// --------------------------------------------------------------------------

/** Request body for selectInitInfo. */
export interface InitInfoBody {
  tin: string;         // 9 chars
  bhfId: string;       // 2 chars
  /** Optional: vsdcBaseUrl, environment, etc. */
  vsdcBaseUrl?: string;
  environment?: 'TEST' | 'PRODUCTION';
}

/** Response data for selectInitInfo (returned on resultCd 000). */
export interface InitInfoData {
  sdcId: string;       // e.g. "SDC001000001"
  mrcNo: string;       // e.g. "WIS01006230" (up to 11 chars)
  dvcId: string;       // device ID from VSDC
  deviceInfo: {
    /** Device serial number */
    dvcSrlNo: string;
    /** VSDC base URL */
    vsdcBaseUrl: string;
    /** Environment */
    environment: 'TEST' | 'PRODUCTION';
  };
}

/** selectInitInfo response. */
export interface SelectInitInfoResponse {
  /** Convenience: just the data field */
  data: InitInfoData;
}

// ---------------------------------------------------------------------------
// 2. /code/selectCodes  (RRA code selection)
// --------------------------------------------------------------------------

/** Request body for selectCodes. */
export interface SelectCodesBody {
  tin: string;
  bhfId: string;
}

/** Code class selection result. */
export interface CodeClassResult {
  /** Code class identifier (e.g. "04" for tax rates) */
  classCd: string;
  /** Code descriptions */
  codes: CodeItem[];
}

/** Individual code item. */
export interface CodeItem {
  /** Code value (e.g. "A", "B", "C", "D" for tax rates) */
  code: string;
  /** Code name/description */
  name: string;
}

/** selectCodes response. */
export interface SelectCodesResponse {
  data: CodeClassResult;
}

// ---------------------------------------------------------------------------
// 3. /itemClass/selectItemsClass  (item class selection)
// --------------------------------------------------------------------------

/** Request body for selectItemsClass. */
export interface SelectItemsClassBody {
  tin: string;
  bhfId: string;
}

/** Item class item. */
export interface ItemClassItem {
  /** Class code */
  classCd: string;
  /** Class name */
  classNm: string;
}

/** selectItemsClass response. */
export interface SelectItemsClassResponse {
  data: ItemClassItem[];
}

// ---------------------------------------------------------------------------
// 4. /customers/selectCustomer  (TIN lookup)
// --------------------------------------------------------------------------

/** Request body for selectCustomer (spec 3.3.2.3, CustReq). */
export interface SelectCustomerBody {
  tin: string;
  bhfId: string;
  /** TIN of the taxpayer to look up. */
  custmTin: string;
}

/** One taxpayer registered with RRA (spec 3.3.2.3, Cust). */
export interface CustomerInfo {
  tin: string;
  /** Taxpayer name (CHAR 60). */
  taxprNm: string;
  /** Taxpayer status (spec 4.2): A active, D discarded. */
  taxprSttsCd: string;
  prvncNm: string | null;
  dstrtNm: string | null;
  sctrNm: string | null;
  locDesc: string | null;
}

/** selectCustomer response data (resultCd 001 = no taxpayer with this TIN). */
export interface SelectCustomerResponse {
  custList: CustomerInfo[];
}

// ---------------------------------------------------------------------------
// 5. /branches/selectBranches  (branch list)
// --------------------------------------------------------------------------

/** Request body for selectBranches. */
export interface SelectBranchesBody {
  tin: string;
  bhfId: string;
}

/** Branch info. */
export interface BranchInfo {
  /** Branch bhfId */
  bhfId: string;
  /** Branch name */
  bhfNm: string;
  /** Branch address */
  addr: string;
  /** Branch phone */
  tel: string;
  /** Email */
  email?: string;
  /** Is HQ */
  isHq: boolean;
}

/** selectBranches response. */
export interface SelectBranchesResponse {
  data: BranchInfo[];
}

// ---------------------------------------------------------------------------
// 6. /notices/selectNotices  (notices)
// --------------------------------------------------------------------------

/** Request body for selectNotices. */
export interface SelectNoticesBody {
  tin: string;
  bhfId: string;
}

/** Notice item. */
export interface NoticeItem {
  /** Notice ID */
  noticeId: string;
  /** Notice title */
  title: string;
  /** Notice message */
  message: string;
  /** Priority */
  priority?: string;
  /** Expiry date */
  expiryDt?: string;
}

/** selectNotices response. */
export interface SelectNoticesResponse {
  data: NoticeItem[];
}

// ---------------------------------------------------------------------------
// 7. /branches/saveBrancheCustomers  (save branch customers)
// --------------------------------------------------------------------------

/** Request body for saveBrancheCustomers (spec 3.3.3.1, BhfCustSaveReq). */
export interface SaveBrancheCustomersBody {
  tin: string;
  bhfId: string;
  /** Customer number (CHAR 9). */
  custNo: string;
  /** Customer TIN (CHAR 9, required). */
  custTin: string;
  /** Customer name (CHAR 60). */
  custNm: string;
  adrs: string | null;
  telNo: string | null;
  email: string | null;
  faxNo: string | null;
  useYn: 'Y' | 'N';
  remark: string | null;
  regrNm: string;
  regrId: string;
  modrNm: string;
  modrId: string;
}

/** saveBrancheCustomers body without tin / bhfId (the outbox worker adds the device's). */
export type CustomerSave = Omit<SaveBrancheCustomersBody, 'tin' | 'bhfId'>;

/** saveBrancheCustomers response: no data. */
export type SaveBrancheCustomersResponse = null;

// ---------------------------------------------------------------------------
// 8. /branches/saveBrancheUsers  (save branch users)
// --------------------------------------------------------------------------

/** Request body for saveBrancheUsers. */
export interface SaveBrancheUsersBody {
  tin: string;
  bhfId: string;
  /** User list */
  users: UserSave[];
}

/** User save data. */
export interface UserSave {
  /** User ID */
  userId: string;
  /** User name */
  userNm: string;
  /** User role */
  roleCd: string;
  /** Branch-specific fields */
  [key: string]: unknown;
}

/** saveBrancheUsers response. */
export interface SaveBrancheUsersResponse {
  data: { saved: number; failed: number };
}

// ---------------------------------------------------------------------------
// 9. /branches/saveBrancheInsurances  (save branch insurances)
// --------------------------------------------------------------------------

/** Request body for saveBrancheInsurances. */
export interface SaveBrancheInsurancesBody {
  tin: string;
  bhfId: string;
  /** Insurance list */
  insurances: InsuranceSave[];
}

/** Insurance save data. */
export interface InsuranceSave {
  /** Insurance ID */
  insId: string;
  /** Insurance name */
  insNm: string;
  /** Premium amount */
  premium: number;
  /** Policy number */
  policyNo?: string;
  /** Expiry date */
  expiryDt?: string;
}

/** saveBrancheInsurances response. */
export interface SaveBrancheInsurancesResponse {
  data: { saved: number; failed: number };
}

// ---------------------------------------------------------------------------
// 10. /items/saveItems  (save items)
// --------------------------------------------------------------------------

/** Request body for saveItems (spec 4.10, one item per call). */
export interface SaveItemsBody {
  tin: string;
  bhfId: string;
  itemCd: string;
  itemClsCd: string;
  /** Item type (code class 24): 1 raw material, 2 finished product, 3 service */
  itemTyCd: '1' | '2' | '3';
  itemNm: string;
  itemStdNm: string | null;
  /** Origin country (code class 05) */
  orgnNatCd: string;
  pkgUnitCd: string;
  qtyUnitCd: string;
  taxTyCd: 'A' | 'B' | 'C' | 'D';
  btchNo: string | null;
  bcd: string | null;
  /** Default unit price, VAT-inclusive, 2 decimals */
  dftPrc: number;
  grpPrcL1: number | null;
  grpPrcL2: number | null;
  grpPrcL3: number | null;
  grpPrcL4: number | null;
  grpPrcL5: number | null;
  addInfo: string | null;
  sftyQty: number | null;
  isrcAplcbYn: 'Y' | 'N';
  useYn: 'Y' | 'N';
  regrNm: string;
  regrId: string;
  modrNm: string;
  modrId: string;
}

/** saveItems body without tin / bhfId (the outbox worker adds the device's). */
export type ItemSave = Omit<SaveItemsBody, 'tin' | 'bhfId'>;

/** Request body for selectItems (spec 4.11). */
export interface SelectItemsBody {
  tin: string;
  bhfId: string;
  /** yyyyMMddHHmmss: items changed after this time */
  lastReqDt: string;
}

/** One item of selectItems: the saveItems fields plus the registering branch and RRA's flag. */
export interface ItemSummary extends Omit<ItemSave, 'regrNm' | 'regrId' | 'modrNm' | 'modrId'> {
  tin?: string;
  regBhfId?: string | null;
  /** Y = RRA modified the item classification */
  rraModYn?: 'Y' | 'N' | null;
}

/** selectItems response data. */
export interface SelectItemsResponse {
  itemList: ItemSummary[] | null;
}

// ---------------------------------------------------------------------------
// 12. /items/saveItemComposition  (BOM / item composition)
// --------------------------------------------------------------------------

/** Request body for saveItemComposition. */
export interface SaveItemCompositionBody {
  tin: string;
  bhfId: string;
  /** BOM entries */
  bom: BomEntry[];
}

/** BOM entry. */
export interface BomEntry {
  /** Parent item code */
  parentItemCd: string;
  /** Child item code */
  childItemCd: string;
  /** Quantity of child per parent */
  quantity: number;
}

/** saveItemComposition response. */
export interface SaveItemCompositionResponse {
  data: { saved: number; failed: number };
}

// ---------------------------------------------------------------------------
// 13. /imports/selectImportItems  (import item selection)
// --------------------------------------------------------------------------

/** Request body for selectImportItems. */
export interface SelectImportItemsBody {
  tin: string;
  bhfId: string;
  /** Optional filter: item class */
  itemClassCd?: string;
}

/** Import item summary. */
export interface ImportItemSummary {
  /** Item code */
  itemCd: string;
  /** Item name */
  itemNm: string;
  /** HS code */
  hsCode?: string;
  /** Country of origin */
  countryOfOrigin?: string;
}

/** selectImportItems response. */
export interface SelectImportItemsResponse {
  data: ImportItemSummary[];
}

// ---------------------------------------------------------------------------
// 14. /imports/updateImportItem  (update import item)
// --------------------------------------------------------------------------

/** Request body for updateImportItem. */
export interface UpdateImportItemBody {
  tin: string;
  bhfId: string;
  /** Item code */
  itemCd: string;
  /** Updated fields */
  itemNm?: string;
  /** HS code */
  hsCode?: string;
  /** Country of origin */
  countryOfOrigin?: string;
  /** Quantity */
  quantity?: number;
}

/** updateImportItem response. */
export interface UpdateImportItemResponse {
  data: { updated: number };
}

// ---------------------------------------------------------------------------
// 15. /trnsSales/saveSales  (sales receipt)
// --------------------------------------------------------------------------

/**
 * Request body for saveSales (spec 3.3.6, TrnsSalesSaveWrReq; sample in issue CMSR-50). Amounts are
 * numbers with 2 decimals; dates yyyyMMddHHmmss (cfmDt, stockRlsDt, cnclReqDt, cnclDt, rfdDt) and
 * yyyyMMdd (salesDt).
 */
export interface SaveSalesBody {
  tin: string;
  bhfId: string;
  invcNo: number;
  /** Original invoice number (refunds); 0 for a sale. */
  orgInvcNo: number;
  custTin: string | null;
  /** Buyer purchase code (B2B). */
  prcOrdCd: string | null;
  custNm: string | null;
  /** N normal, C copy, T training, P proforma. */
  salesTyCd: 'N' | 'C' | 'T' | 'P';
  /** S sale, R refund. */
  rcptTyCd: 'S' | 'R';
  /** Payment type (code class 07). */
  pmtTyCd: string;
  /** Sales status (code class 11): 02 approved. */
  salesSttsCd: string;
  cfmDt: string;
  salesDt: string;
  stockRlsDt: string | null;
  cnclReqDt: string | null;
  cnclDt: string | null;
  rfdDt: string | null;
  rfdRsnCd: string | null;
  totItemCnt: number;
  taxblAmtA: number;
  taxblAmtB: number;
  taxblAmtC: number;
  taxblAmtD: number;
  taxRtA: number;
  taxRtB: number;
  taxRtC: number;
  taxRtD: number;
  taxAmtA: number;
  taxAmtB: number;
  taxAmtC: number;
  taxAmtD: number;
  totTaxblAmt: number;
  totTaxAmt: number;
  totAmt: number;
  prchrAcptcYn: 'Y' | 'N';
  remark: string | null;
  regrId: string;
  regrNm: string;
  modrId: string;
  modrNm: string;
  receipt: SaveSalesReceipt;
  itemList: SalesItem[];
}

/** receipt{} block of saveSales. */
export interface SaveSalesReceipt {
  custTin: string | null;
  custMblNo: string | null;
  /** Z report number. */
  rptNo: number;
  trdeNm: string;
  adrs: string;
  topMsg: string | null;
  btmMsg: string | null;
  prchrAcptcYn: 'Y' | 'N';
}

/** One line of saveSales itemList. */
export interface SalesItem {
  itemSeq: number;
  itemCd: string;
  itemClsCd: string;
  itemNm: string;
  bcd: string | null;
  pkgUnitCd: string;
  pkg: number;
  qtyUnitCd: string;
  qty: number;
  prc: number;
  splyAmt: number;
  dcRt: number;
  dcAmt: number;
  isrccCd: string | null;
  isrccNm: string | null;
  isrcRt: number | null;
  isrcAmt: number | null;
  taxTyCd: string;
  taxblAmt: number;
  taxAmt: number;
  totAmt: number;
}

/** saveSales response data (sample in issue CMSR-50). */
export interface SaveSalesResponse {
  /** Counter of this receipt type (A in "A/B RT"). */
  rcptNo: number;
  /** Internal data (26 characters); absent on training / proforma. */
  intrlData: string | null;
  /** Receipt signature (16 characters); absent on training / proforma. */
  rcptSign: string | null;
  /** Total counter (B in "A/B RT"). */
  totRcptNo: number;
  /** VSDC signing time, yyyyMMddHHmmss. */
  vsdcRcptPbctDate: string;
  sdcId: string;
  mrcNo: string;
}

// ---------------------------------------------------------------------------
// 16. /trnsPurchase/selectTrnsPurchaseSales  (purchase selection)
// --------------------------------------------------------------------------

/** Request body for selectTrnsPurchaseSales. */
export interface SelectTrnsPurchaseSalesBody {
  tin: string;
  bhfId: string;
  /** Optional: purchase code */
  purchaseCode?: string;
}

/** Purchase sales item. */
export interface PurchaseSalesItem {
  /** Invoice number */
  invcNo: string;
  /** Supplier TIN */
  supTin: string;
  /** Item code */
  itemCd: string;
  /** Quantity */
  qty: number;
  /** Unit price */
  price: number;
}

/** selectTrnsPurchaseSales response. */
export interface SelectTrnsPurchaseSalesResponse {
  data: PurchaseSalesItem[];
}

// ---------------------------------------------------------------------------
// 17. /trnsPurchase/savePurchases  (save purchases)
// --------------------------------------------------------------------------

/** Request body for savePurchases. */
export interface SavePurchasesBody {
  tin: string;
  bhfId: string;
  /** Purchase items */
  purchases: PurchaseSave[];
}

/** Purchase save item. */
export interface PurchaseSave {
  /** Invoice number */
  invcNo: string;
  /** Supplier TIN */
  supTin: string;
  /** Item code */
  itemCd: string;
  /** Quantity */
  qty: number;
  /** Unit price */
  price: number;
  /** Purchase date */
  purchDate: string;
}

/** savePurchases response. */
export interface SavePurchasesResponse {
  data: { saved: number; failed: number };
}

// ---------------------------------------------------------------------------
// 18. /stock/selectStockItems  (stock selection)
// --------------------------------------------------------------------------

/** Request body for selectStockItems. */
export interface SelectStockItemsBody {
  tin: string;
  bhfId: string;
  /** Optional: item code */
  itemCd?: string;
  /** Optional: branch ID */
  branchId?: string;
}

/** Stock item info. */
export interface StockItem {
  /** Item code */
  itemCd: string;
  /** Current quantity */
  currentQty: number;
  /** Unit of measure */
  unit: string;
  /** Minimum stock */
  minStock: number;
  /** Maximum stock */
  maxStock: number;
}

/** selectStockItems response. */
export interface SelectStockItemsResponse {
  data: StockItem;
}

// ---------------------------------------------------------------------------
// 19. /stock/saveStockItems  (save stock movement)
// --------------------------------------------------------------------------

/**
 * Request body for saveStockItems (spec 4.18, RRA #72): one stock movement (stored-and-released) with
 * its lines. `tin` and `bhfId` are added by the outbox worker from the device.
 */
export interface SaveStockItemsBody {
  tin: string;
  bhfId: string;
  /** Stored-and-released number, gap-free per branch. */
  sarNo: number;
  /** Original sarNo (the same as sarNo unless the movement reverses another one). */
  orgSarNo: number;
  /** Registration type (code class 31): A automatic, M manual. */
  regTyCd: 'A' | 'M';
  custTin: string | null;
  custNm: string | null;
  custBhfId: string | null;
  /** Stock in/out type (code class 12): 01–06 in, 11–16 out. */
  sarTyCd: string;
  /** Occurred date yyyyMMdd. */
  ocrnDt: string;
  totItemCnt: number;
  totTaxblAmt: number;
  totTaxAmt: number;
  totAmt: number;
  remark: string | null;
  regrId: string;
  regrNm: string;
  modrNm: string;
  modrId: string;
  itemList: StockIoItem[];
}

/** One line of saveStockItems. */
export interface StockIoItem {
  itemSeq: number;
  itemCd: string;
  itemClsCd: string;
  itemNm: string;
  bcd: string | null;
  pkgUnitCd: string;
  pkg: number;
  qtyUnitCd: string;
  qty: number;
  /** Expiry date yyyyMMdd. */
  itemExprDt: string | null;
  prc: number;
  splyAmt: number;
  totDcAmt: number;
  taxblAmt: number;
  taxTyCd: string;
  taxAmt: number;
  totAmt: number;
}

/** saveStockItems response. */
export interface SaveStockItemsResponse {
  data: null;
}

// ---------------------------------------------------------------------------
// 20. /stockMaster/saveStockMaster  (remaining stock master)
// --------------------------------------------------------------------------

/** Request body for saveStockMaster (spec 4.19, RRA #73): remaining quantity of one item. */
export interface SaveStockMasterBody {
  tin: string;
  bhfId: string;
  itemCd: string;
  /** Remaining quantity after the movement. */
  rsdQty: number;
  regrId: string;
  regrNm: string;
  modrNm: string;
  modrId: string;
}

/** saveStockMaster response. */
export interface SaveStockMasterResponse {
  data: null;
}

// ---------------------------------------------------------------------------
// Union types for all endpoint response data
// --------------------------------------------------------------------------

/** All possible VSDC response data types. */
export type VsdcResponseData =
  | InitInfoData
  | CodeClassResult
  | ItemClassItem[]
  | CustomerInfo
  | BranchInfo[]
  | NoticeItem[]
  | { saved: number; failed: number }
  | ItemSave[]
  | ItemSummary[]
  | BomEntry[]
  | ImportItemSummary[]
  | { updated: number }
  | { rcptNo: string; totRcptNo: string; intrlData: string; rcptSign: string; sdcId: string; mrcNo: string; lastSaleInvcNo: number; lastSaleRcptNo: number }
  | PurchaseSalesItem[]
  | { saved: number; failed: number }
  | StockItem
  | { updated: number };

/** Union of all VSDC response types. */
export type VsdcAllResponses = VsdcResponse<VsdcResponseData>;

// Decimal type alias: number (used for money amounts; real Decimal from @cmsr/shared)