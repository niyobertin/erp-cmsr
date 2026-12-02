import { describe, expect, it } from 'vitest';
import { VSDC_RESULT_ACTIONS, VSDC_RESULT_CODES, describeVsdcResult, formatVsdcResult, isVsdcSuccess } from './vsdcResult.js';
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const ALL = ['000', '001', ...range(881, 884), ...range(891, 899), ...range(900, 903), ...range(910, 912), '921', '922', ...range(990, 999)];
describe('VSDC result codes (RRA #75)', () => {
    it('maps every code of spec v1.0.5 §4.14 and nothing else', () => {
        expect(Object.keys(VSDC_RESULT_CODES).sort()).toEqual([...ALL].sort());
        for (const code of ALL) {
            const info = describeVsdcResult(code);
            expect(info.known).toBe(true);
            expect(info.message.length).toBeGreaterThan(10);
            expect(VSDC_RESULT_ACTIONS).toContain(info.action);
            expect(info.errorCode).toMatch(/^[A-Z_]+$/);
        }
    });
    it('treats only 000 and 001 as success', () => {
        expect(ALL.filter(isVsdcSuccess)).toEqual(['000', '001']);
        expect(describeVsdcResult('001').success).toBe(true);
        expect(describeVsdcResult('881').success).toBe(false);
    });
    it('asks the cashier to fix the purchase code or TIN (881–884, 422)', () => {
        for (const code of ['881', '882', '883'])
            expect(describeVsdcResult(code)).toMatchObject({ action: 'FIX_INPUT', httpStatus: 422, field: 'prcOrdCd' });
        expect(describeVsdcResult('884')).toMatchObject({ action: 'FIX_INPUT', httpStatus: 422, field: 'custTin', errorCode: 'CUSTOMER_TIN_INVALID' });
    });
    it('marks 910–912 terminal (no retry) and 999 / transient client errors retryable', () => {
        for (const code of ['910', '911', '912'])
            expect(describeVsdcResult(code)).toMatchObject({ terminal: true, retryable: false });
        expect(describeVsdcResult('999')).toMatchObject({ retryable: true, action: 'RETRY', httpStatus: 502 });
        expect(describeVsdcResult('894').retryable).toBe(true);
        expect(describeVsdcResult('893').retryable).toBe(false);
        expect(ALL.filter((code) => describeVsdcResult(code).terminal)).toEqual(['910', '911', '912']);
    });
    it('sends device installation problems to RRA', () => {
        expect(describeVsdcResult('901')).toMatchObject({ action: 'CONTACT_RRA', errorCode: 'DEVICE_NOT_VALID' });
        expect(describeVsdcResult('902')).toMatchObject({ httpStatus: 409, errorCode: 'DEVICE_ALREADY_INSTALLED' });
    });
    it('still shows the raw code and VSDC message for an unknown code', () => {
        const info = describeVsdcResult(' 777 ', 'Strange failure');
        expect(info).toMatchObject({ code: '777', known: false, success: false, retryable: false, vsdcMessage: 'Strange failure' });
        expect(info.message).toContain('777');
        expect(info.message).toContain('Strange failure');
        expect(formatVsdcResult('777')).toContain('(RRA code 777)');
        expect(describeVsdcResult(undefined).code).toBe('');
    });
    it('formats a one-line message with the code', () => {
        expect(formatVsdcResult('882', 'Purchase code is invalid')).toBe(`${VSDC_RESULT_CODES['882'].message} (RRA code 882)`);
    });
});
//# sourceMappingURL=vsdcResult.test.js.map