import { describe, expect, it } from 'vitest';
import { autoAllocate, summarize } from './allocate.js';

const docs = [
  { documentId: 'a', openBalance: '10000.00' },
  { documentId: 'b', openBalance: '20000.00' },
  { documentId: 'c', openBalance: '5000.00' },
];

describe('payment allocation (CMSR-70)', () => {
  it('allocates oldest first, each up to its open balance', () => {
    expect(autoAllocate('25000', docs)).toEqual({ a: '10000.00', b: '15000.00' });
    expect(autoAllocate('10000', docs)).toEqual({ a: '10000.00' });
    expect(autoAllocate('99999', docs)).toEqual({ a: '10000.00', b: '20000.00', c: '5000.00' });
    expect(autoAllocate('', docs)).toEqual({});
  });

  it('summarizes what is allocated and what stays as credit', () => {
    expect(summarize('50000', { a: '10000', b: '20000' }, docs)).toEqual({ allocated: '30000.00', unallocated: '20000.00', overBalance: {}, overPayment: false });
  });

  it('flags an allocation above the open balance and allocations above the payment', () => {
    const s = summarize('15000', { a: '10000.01', b: '20000' }, docs);
    expect(s.overBalance).toEqual({ a: true });
    expect(s.overPayment).toBe(true);
    expect(s.unallocated).toBe('0.00');
  });
});
