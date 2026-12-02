import { describe, expect, it } from 'vitest';
import { fromVsdcDateTime, toVsdcDateTime } from './date.js';
import { companySyncKey, listNoticesQuerySchema } from './notices.js';
describe('fromVsdcDateTime (CMSR-27)', () => {
    it('reads yyyyMMddHHmmss as Africa/Kigali time', () => {
        expect(fromVsdcDateTime('20200218191141')?.toISOString()).toBe('2020-02-18T17:11:41.000Z');
        expect(toVsdcDateTime(fromVsdcDateTime('20261201000500'))).toBe('20261201000500');
    });
    it('rejects malformed or impossible values', () => {
        for (const value of [null, '', '2020021819114', '20200231120000', '20200218250000', 'abcdefghijklmn'])
            expect(fromVsdcDateTime(value)).toBeNull();
    });
});
describe('notices query', () => {
    it('parses unread and paging, and builds per-company sync keys', () => {
        expect(listNoticesQuerySchema.parse({ unread: 'true' })).toEqual({ unread: true, page: 1, pageSize: 25 });
        expect(listNoticesQuerySchema.parse({}).unread).toBeUndefined();
        expect(companySyncKey('notices', 'abc')).toBe('notices:abc');
    });
});
//# sourceMappingURL=notices.test.js.map