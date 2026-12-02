import { describe, expect, it } from 'vitest';
import { addDaysIso, kigaliDateParts, kigaliDayStart, kigaliMonthRange, toKigaliIsoDate, toVsdcDate } from './date.js';
describe('shared package', () => it('formats VSDC dates', () => expect(toVsdcDate(new Date('2026-01-01T22:00:00Z'))).toBe('20260102')));
describe('kigaliDateParts', () => it('uses the Kigali calendar', () => expect(kigaliDateParts(new Date('2026-11-30T22:30:00Z'))).toEqual({ year: 2026, month: 12, day: 1, hour: 0 })));
describe('Kigali day helpers', () => {
    it('maps days and months in Kigali time', () => {
        expect(kigaliDayStart('2026-11-01').toISOString()).toBe('2026-10-31T22:00:00.000Z');
        expect(toKigaliIsoDate(new Date('2026-11-30T22:30:00Z'))).toBe('2026-12-01');
        expect(kigaliMonthRange(new Date('2026-02-10T10:00:00Z'))).toEqual({ from: '2026-02-01', to: '2026-02-28' });
        expect(addDaysIso('2026-11-30', 1)).toBe('2026-12-01');
    });
});
//# sourceMappingURL=index.test.js.map