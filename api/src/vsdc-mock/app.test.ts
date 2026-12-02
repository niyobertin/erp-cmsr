import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createVsdcMockApp } from './app.js';

const app = createVsdcMockApp();

describe('development VSDC mock', () => {
  it('initializes a device with the requested TIN, branch and serial', async () => {
    const response = await request(app)
      .post('/initializer/selectInitInfo')
      .send({ tin: '999991130', bhfId: '00', dvcSrlNo: 'dvcv1130' })
      .expect(200);

    expect(response.body).toMatchObject({
      resultCd: '000',
      data: {
        info: {
          tin: '999991130',
          bhfId: '00',
          dvcId: '9990000997006310',
          sdcId: 'SDC001000001',
          mrcNo: 'WIS00001234',
          lastSaleInvcNo: 0,
        },
      },
    });
    expect(response.body.resultDt).toMatch(/^\d{14}$/);
  });

  it('can simulate a VSDC initialization rejection', async () => {
    const response = await request(app)
      .post('/initializer/selectInitInfo')
      .set('x-mock-result', '901')
      .send({ tin: '999991130', bhfId: '00', dvcSrlNo: 'dvcv1130' })
      .expect(200);

    expect(response.body).toMatchObject({ resultCd: '901', data: null });
  });

  it('returns a VSDC validation result for an incomplete request', async () => {
    const response = await request(app).post('/initializer/selectInitInfo').send({ tin: '999991130' }).expect(200);
    expect(response.body).toMatchObject({ resultCd: '910', data: null });
  });

  it('reports an unknown endpoint instead of pretending it succeeded', async () => {
    const response = await request(app).post('/trnsSales/saveSales').send({}).expect(404);
    expect(response.body.resultCd).toBe('999');
  });
});
