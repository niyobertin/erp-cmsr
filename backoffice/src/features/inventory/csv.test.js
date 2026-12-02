import { describe, expect, it } from 'vitest';
import { toCsv } from './csv.js';
describe('toCsv', () => {
    it('quotes commas, quotes and line breaks, and keeps negative numbers', () => {
        expect(toCsv([['Item', 'Qty'], ['Soda, 500ml', '-1.000'], ['Say "hi"', null]])).toBe('Item,Qty\r\n"Soda, 500ml",-1.000\r\n"Say ""hi""",');
    });
    it('neutralises spreadsheet formulas', () => {
        expect(toCsv([['=SUM(A1)', '@cmd', '+1']])).toBe("'=SUM(A1),'@cmd,'+1");
    });
});
//# sourceMappingURL=csv.test.js.map