import { describe, expect, it } from 'vitest';
import { describeShortages, saleClientErrorField, saleClientSchema, stockCheckQuerySchema, validateSaleClient } from './sales.js';

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const rules = (input: Record<string, unknown>, customer: { tin: string | null; name: string; mobile: string | null } | null = null, requireClientMobile = false) =>
  validateSaleClient(saleClientSchema.parse(input), customer, { requireClientMobile });

describe('validateSaleClient (CMSR-39)', () => {
  it('requires a 6-character purchase code and a name with a typed TIN', () => {
    expect(rules({ custTin: '100600570', custName: 'SAMPLE LTD', purchaseCode: 'AB12CD' })).toEqual({
      ok: true,
      client: { custTin: '100600570', custNm: 'SAMPLE LTD', custMobile: null, prcOrdCd: 'AB12CD' },
    });
    const missing = rules({ custTin: '100600570' });
    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.issues.map((issue) => issue.code)).toEqual(['CUSTOMER_NAME_REQUIRED', 'PURCHASE_CODE_REQUIRED']);
  });

  it.each([
    ['12345', 'PURCHASE_CODE_FORMAT'],
    ['AB_12C', 'PURCHASE_CODE_FORMAT'],
    ['AB-12C', 'PURCHASE_CODE_FORMAT'],
  ])('rejects purchase code %s', (purchaseCode, code) => {
    const result = rules({ custTin: '100600570', custName: 'X', purchaseCode: purchaseCode.slice(0, 6) });
    expect(!result.ok && result.issues[0]!.code).toBe(code);
  });

  it('takes TIN, name and mobile from the saved customer, typed values win', () => {
    const customer = { tin: '107397100', name: 'ERIRWANDA', mobile: '0788000111' };
    expect(rules({ customerId: ID, purchaseCode: 'XY9876' }, customer)).toEqual({
      ok: true,
      client: { custTin: '107397100', custNm: 'ERIRWANDA', custMobile: '0788000111', prcOrdCd: 'XY9876' },
    });
    const missing = rules({ customerId: ID }, customer);
    expect(!missing.ok && missing.issues).toEqual([expect.objectContaining({ code: 'PURCHASE_CODE_REQUIRED', field: 'purchaseCode' })]);
  });

  it('validates the TIN format', () => {
    const result = rules({ custTin: '12345678', custName: 'X', purchaseCode: 'ABCDEF' });
    expect(!result.ok && result.issues[0]).toMatchObject({ code: 'CUSTOMER_TIN_FORMAT', field: 'custTin' });
  });

  it('without TIN: mobile optional by default, required by the setting, format always checked', () => {
    expect(rules({})).toEqual({ ok: true, client: { custTin: null, custNm: null, custMobile: null, prcOrdCd: null } });
    const required = rules({}, null, true);
    expect(!required.ok && required.issues[0]).toMatchObject({ code: 'MOBILE_REQUIRED', field: 'custMobile' });
    expect(rules({ custMobile: '0788123456' }, null, true)).toMatchObject({ ok: true, client: { custMobile: '0788123456' } });
    const bad = rules({ custMobile: '12345' });
    expect(!bad.ok && bad.issues[0]).toMatchObject({ code: 'MOBILE_FORMAT' });
  });

  it('ignores a purchase code when there is no TIN', () => {
    expect(rules({ purchaseCode: 'ABCDEF' })).toMatchObject({ ok: true, client: { prcOrdCd: null } });
  });
});

describe('saleClientErrorField: API errors to form fields', () => {
  it('maps 881–883 to the purchase code and 884 to the TIN', () => {
    for (const rraResultCd of ['881', '882', '883']) expect(saleClientErrorField({ details: { rraResultCd, field: 'prcOrdCd' } })).toBe('purchaseCode');
    expect(saleClientErrorField({ details: { rraResultCd: '884' } })).toBe('custTin');
    expect(saleClientErrorField({ details: { field: 'custMobile' } })).toBe('custMobile');
    expect(saleClientErrorField({ details: { field: 'lines' } })).toBeNull();
    expect(saleClientErrorField({})).toBeNull();
  });
});

describe('stock check helpers (CMSR-45)', () => {
  it('parses lines and describes shortages', () => {
    expect(stockCheckQuerySchema.parse({ lines: `${ID}:2.5,${ID}:1` }).lines).toEqual([
      { itemId: ID, qty: '2.5' },
      { itemId: ID, qty: '1' },
    ]);
    expect(stockCheckQuerySchema.safeParse({ lines: `${ID}:abc` }).success).toBe(false);
    expect(describeShortages({ lines: [{ itemId: ID, itemCd: 'X', name: 'Soda', requested: '5.000', available: '2.500' }] })).toEqual(['Soda: 2.5 in stock, 5 asked']);
    expect(describeShortages(null)).toEqual([]);
  });
});

describe('buyer mobile (RRA #35)', () => {
  const check = (input: Record<string, unknown>) => validateSaleClient(saleClientSchema.parse(input), null, { requireClientMobile: true });
  const codes = (input: Record<string, unknown>) => {
    const result = check(input);
    return result.ok ? [] : result.issues.map((issue) => issue.code);
  };
  it('is required with a TIN as well as without', () => {
    expect(codes({})).toContain('MOBILE_REQUIRED');
    expect(codes({ custTin: '999991130', custName: 'Buyer', purchaseCode: 'ABC123' })).toEqual(['MOBILE_REQUIRED']);
    expect(codes({ custMobile: '0788123456' })).toEqual([]);
  });
});
