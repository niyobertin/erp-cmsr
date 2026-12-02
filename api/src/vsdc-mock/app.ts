import express, { type Express } from 'express';
import { z } from 'zod';

const initRequestSchema = z.object({
  tin: z.string().min(1),
  bhfId: z.string().min(1),
  dvcSrlNo: z.string().min(1),
});

const resultMessages: Record<string, string> = {
  '000': 'It is succeeded',
  '901': 'Invalid device',
  '902': 'Device already installed',
  '903': 'Only VSDC device',
  '999': 'Unknown error',
};

function nowForVsdc(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
}

export function createVsdcMockApp(): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', mode: 'development-vsdc-mock' }));

  app.post('/initializer/selectInitInfo', (req, res) => {
    const request = initRequestSchema.safeParse(req.body);
    if (!request.success) {
      return res.json({
        resultCd: '910',
        resultMsg: 'Request parameter error',
        resultDt: nowForVsdc(),
        data: null,
      });
    }

    const resultCd = req.header('x-mock-result') ?? '000';
    const resultMsg = resultMessages[resultCd] ?? 'Mocked VSDC result';
    const data =
      resultCd === '000'
        ? {
            info: {
              tin: request.data.tin,
              taxprNm: 'DEMO SHOP LTD',
              bhfId: request.data.bhfId,
              prvncNm: 'KIGALI CITY',
              dstrtNm: 'GASABO',
              sctrNm: 'REMERA',
              locDesc: 'KN 5 St.',
              mgrNm: 'Demo Manager',
              mgrTelNo: '0780000000',
              mgrEmail: 'demo@example.rw',
              dvcId: '9990000997006310',
              sdcId: 'SDC001000001',
              mrcNo: 'WIS00001234',
              lastSaleInvcNo: 0,
              lastPchsInvcNo: 0,
              lastSaleRcptNo: 0,
            },
          }
        : null;

    return res.json({ resultCd, resultMsg, resultDt: nowForVsdc(), data });
  });

  app.post(['/code/selectCodes', '/itemClass/selectItemsClass', '/branches/selectBranches', '/notices/selectNotices'], (_req, res) =>
    res.json({
      resultCd: '001',
      resultMsg: 'There is no search result',
      resultDt: nowForVsdc(),
      data: null,
    }),
  );

  app.use((_req, res) =>
    res.status(404).json({
      resultCd: '999',
      resultMsg: 'Endpoint is not implemented by the development VSDC mock',
      resultDt: nowForVsdc(),
      data: null,
    }),
  );

  return app;
}
