import { describe, expect, it } from 'vitest';
import { buildWholesalePayments, dueDateFor } from './wholesale.js';

describe('wholesale payments (CMSR-55)', () => {
  it('pays the whole total with one method when not on credit', () => {
    expect(buildWholesalePayments({ total: '30000', credit: false, methodCd: '06', payNow: '5' })).toEqual([
      { methodCd: '06', amount: '30000.00' },
    ]);
  });

  it('puts the remainder on credit (02) after the amount paid now', () => {
    expect(buildWholesalePayments({ total: '30000', credit: true, methodCd: '01', payNow: '10000' })).toEqual([
      { methodCd: '01', amount: '10000.00' },
      { methodCd: '02', amount: '20000.00' },
    ]);
  });

  it('puts everything on credit when nothing is paid now, and never more than the total', () => {
    expect(buildWholesalePayments({ total: '30000', credit: true, methodCd: '01', payNow: '' })).toEqual([
      { methodCd: '02', amount: '30000.00' },
    ]);
    expect(buildWholesalePayments({ total: '30000', credit: true, methodCd: '01', payNow: '99999' })).toEqual([
      { methodCd: '01', amount: '30000.00' },
    ]);
  });

  it('builds nothing for an empty cart', () => {
    expect(buildWholesalePayments({ total: '0', credit: true, methodCd: '01', payNow: '0' })).toEqual([]);
  });

  it('adds the payment terms to the sale day', () => {
    expect(dueDateFor('2026-12-14', 30)).toBe('2027-01-13');
    expect(dueDateFor('2026-12-14', 0)).toBe('2026-12-14');
  });
});
