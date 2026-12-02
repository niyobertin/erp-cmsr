import { describe, expect, it } from 'vitest';
import { vsdcResultError } from './errors.js';

describe('vsdcResultError', () => {
  it('maps a known resultCd to status, code and RRA details', () => {
    const error = vsdcResultError('884', 'Invalid customer TIN was provided');
    expect(error).toMatchObject({ status: 422, code: 'CUSTOMER_TIN_INVALID' });
    expect(error.details).toEqual({
      rraResultCd: '884',
      rraResultMsg: 'Invalid customer TIN was provided',
      action: 'FIX_INPUT',
      retryable: false,
      field: 'custTin',
    });
  });

  it('keeps the raw code of an unknown result', () => {
    const error = vsdcResultError('123');
    expect(error.status).toBe(502);
    expect(error.message).toContain('123');
    expect(error.details).toMatchObject({ rraResultCd: '123' });
  });

  it('never answers 2xx, even for a success code passed by mistake', () => {
    expect(vsdcResultError('000').status).toBe(502);
  });
});
