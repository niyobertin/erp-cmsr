import { describe, expect, it } from 'vitest';
import { InitInfoBody, InitInfoData } from './index.js';

describe('vsdc-types', () => {
  it('InitInfoBody has required fields', () => {
    const body: InitInfoBody = { tin: '999991130', bhfId: '00' };
    expect(body.tin).toBe('999991130');
    expect(body.bhfId).toBe('00');
  });

  it('InitInfoData has the expected fields', () => {
    const data: InitInfoData = {
      sdcId: 'SDC001000001',
      mrcNo: 'WIS01006230',
      dvcId: 'dvcv1130',
      deviceInfo: {
        dvcSrlNo: 'dvcv1130',
        vsdcBaseUrl: 'http://localhost:8089',
        environment: 'TEST',
      },
    };
    expect(data.sdcId).toBe('SDC001000001');
    expect(data.mrcNo).toBe('WIS01006230');
  });
});