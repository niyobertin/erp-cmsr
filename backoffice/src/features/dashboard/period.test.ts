import { describe, expect, it } from 'vitest';
import { rangeFor } from './period.js';

describe('dashboard periods', () => {
  it('gives Kigali calendar ranges ending today', () => {
    expect(rangeFor('day', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(rangeFor('week', '2026-12-10')).toEqual({ from: '2026-12-07', to: '2026-12-10' }); // Thursday
    expect(rangeFor('week', '2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' }); // Sunday
    expect(rangeFor('week', '2026-12-07')).toEqual({ from: '2026-12-07', to: '2026-12-07' }); // Monday
    expect(rangeFor('week', '2027-01-02')).toEqual({ from: '2026-12-28', to: '2027-01-02' }); // across years
    expect(rangeFor('month', '2026-12-10')).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });

  it('accepts only a complete, ordered custom range', () => {
    expect(rangeFor('custom', '2026-12-10', { from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(rangeFor('custom', '2026-12-10', { from: '2026-11-30', to: '2026-11-01' })).toBeNull();
    expect(rangeFor('custom', '2026-12-10', { from: '2026-11-01' })).toBeNull();
  });
});
