import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { renderListPdf, renderXzPdf } from './rraPdf.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
const counters = new Map<string, number>();
const today = toKigaliIsoDate(new Date());

/** The text of a PDF made by pdfkit: inflate the content streams and read the shown strings (hex or literal). */
function pdfText(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  let text = '';
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1]!, 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    // pdfkit splits a string at kerning pairs: one TJ array is one shown line, so join its pieces.
    const decode = (chunk: string) => [...chunk.matchAll(/<([0-9a-fA-F]+)>|\(((?:\\.|[^\\)])*)\)/g)].map((m) => (m[1] ? Buffer.from(m[1], 'hex').toString('latin1') : (m[2] ?? '').replace(/\\(.)/g, '$1'))).join('');
    for (const shown of content.matchAll(/\[([^\]]*)\]\s*TJ|(<[0-9a-fA-F]+>|\((?:\\.|[^\\)])*\))\s*Tj/g)) text += `${decode(shown[1] ?? shown[2] ?? '')}\n`;
  }
  return text;
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, (body: Record<string, unknown>) => {
    const next = (key: string) => {
      const value = (counters.get(key) ?? 0) + 1;
      counters.set(key, value);
      return value;
    };
    return vsdcOk({ rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`), intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: next('total'), vsdcRcptPbctDate: '20261210100000', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
  });
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
  setup = await createCompanyWithDevice(vsdc.url, 'TEMPLATE LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Report item', defaultPrice: '1180', taxTyCd: 'B' });
  await stockIn(setup, [{ itemId: item.id, qty: 100 }]);
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

const sell = async (qty: number, methodCd: string, extra: Record<string, unknown> = {}) =>
  (await request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty }], payments: [{ methodCd, amount: String(qty * 1180) }], ...extra }).expect(201)).body.invoice as { id: string; invcNo: number };
const get = (path: string) => request(app).get(`/api/v1${path}`).set(setup.admin.auth).buffer(true).parse((res, done) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
});

describe('RRA report templates (X, Z, PLU, sales, purchases, imports)', () => {
  beforeAll(async () => {
    const cash = await sell(3, '01');
    await sell(2, '06', { custTin: '788282673', custName: 'Steven Nzeyimana', purchaseCode: '123456' });
    await request(app)
      .post(`/api/v1/sales/invoices/${cash.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one', recipientName: 'Jean', payments: [{ methodCd: '01', amount: 1180 }] })
      .expect(201);
    await prisma.purchase.create({
      data: {
        companyId: setup.company.id, branchId: setup.hq.id, purchaseNo: `P-${randomUUID().slice(0, 8)}`, supplierName: 'TESTING COMPANY 14 LTD', spplrTin: '999909695', spplrInvcNo: 2440932811,
        totalAmount: '9000', totTaxAmt: '0', purchasedAt: new Date(), status: 'APPROVED',
        lines: { create: [{ itemSeq: 1, itemId: item.id, qtyUnitCd: 'U', qty: '1', unitPrice: '9000', supplyAmt: '9000', taxTyCd: 'A', taxableAmt: '9000', taxAmt: '0', totalAmt: '9000' }] },
      },
    });
    await prisma.importItem.create({
      data: { companyId: setup.company.id, branchId: setup.hq.id, taskCd: '2301', dclDe: today.replace(/-/g, ''), itemSeq: 1, dclNo: 'C1416-2020-KESCT', hsCd: '7306', itemName: 'RECT TUBE 80*40*1.12MM*6MTR', qty: '32002', qtyUnitCd: 'KGM', statusCd: '2', supplierName: 'DOSHI & CO HARD WARE LTD-SPD', agentName: 'CARE CLEARING AND FREIGHT', fcurAmount: '25296', fcurCode: 'USD' },
    });
  });

  it('X and Z carry the figures the template shows: VAT per payment method and the copy / training split', async () => {
    const x = (await request(app).get('/api/v1/reports/x').set(setup.admin.auth).expect(200)).body.data;
    expect(x.paymentsByMethod).toEqual([{ methodCd: '01', methodName: 'CASH', sales: '3540.00', refunds: '1180.00' }, { methodCd: '06', methodName: 'MOBILE MONEY', sales: '2360.00', refunds: '0.00' }]);
    // 18% VAT inside the payments: 3540 × 18/118 = 540, 1180 × 18/118 = 180, 2360 × 18/118 = 360.
    expect(x.taxByMethod).toEqual([{ methodCd: '01', sales: '540.00', refunds: '180.00' }, { methodCd: '06', sales: '360.00', refunds: '0.00' }]);
    expect(x.copiesBy).toEqual({ CS: 0, CR: 0 });
    expect(x.trainingBy).toEqual({ TS: 0, TR: 0 });
  });

  it('downloads the X and Z reports as PDF on the template (portrait A4, labels, payment names, VAT per tax rate)', async () => {
    const xPdf = await get('/reports/x?format=pdf').expect(200);
    expect(xPdf.headers['content-type']).toBe('application/pdf');
    expect(xPdf.headers['content-disposition']).toContain('X_Report_');
    const body = xPdf.body as Buffer;
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(body.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');
    const text = pdfText(body);
    for (const label of ['X Report', 'Trade Name:', 'TEMPLATE LTD', 'MRC:', 'WIS01006230', 'All Transactions', 'Total Sales Amount (NS)', '5,900 RWF', 'Number of Refund Receipts (NR)', 'CIS:', 'ERP-CMSR', 'X daily report', 'Taxable Amounts', 'Tax rate', 'CASH', 'MOBILE MONEY', '900.00 RWF', '180.00 RWF', 'Number of Receipt Copies (CS/CR)', 'CS : 0 | CR : 0', 'TS : 0 | TR : 0', 'All discounts', 'Other registrations that have reduced the day sales and their amount', 'None']) {
      expect(text, label).toContain(label);
    }
    await request(app).post('/api/v1/reports/z').set(setup.admin.auth).expect(201);
    const zPdf = await get('/reports/z/1?format=pdf').expect(200);
    expect(zPdf.headers['content-disposition']).toContain('Z_Report_');
    expect(pdfText(zPdf.body as Buffer)).toContain('Z Report');
    expect(await prisma.auditLog.count({ where: { entity: 'ZReport', action: 'EXPORT' } })).toBeGreaterThan(0);
  });

  it('a stored Z report without the per-method VAT split or per-kind counts still prints', async () => {
    const data = {
      tradeName: 'OLD LTD', tin: '900000001', reportType: 'Z' as const, reportNo: 3, generatedAt: '2026-01-02T10:00:00Z', periodFrom: '2026-01-01T00:00:00Z', periodTo: '2026-01-02T10:00:00Z', cisDesignation: 'x', mrc: 'M1',
      nsTotal: '1180.00', nsTotalByGroup: { A: '0.00', B: '1180.00' }, nsCount: 1, nrTotal: '0.00', nrCount: 0, taxableByRate: [], taxByRate: [], openingDeposit: '0.00', itemsSold: '1',
      copies: { count: 2, amount: '0' }, training: { count: 0, amount: '0' }, proforma: { count: 0, amount: '0' }, paymentsByMethod: [{ methodCd: '01', sales: '1180.00', refunds: '0.00' }], discounts: '0.00', otherReductions: '0.00', incompleteSales: 0,
    };
    const text = pdfText(await renderXzPdf({ data, methodNames: new Map([['01', 'CASH']]), generatedAt: new Date() }));
    expect(text).toContain('Number of Receipt Copies (CS/CR)');
    expect(text).toContain('Z daily report #3');
  });

  it('PLU, sales, purchases and imports PDFs are landscape on the template with the template columns', async () => {
    const plu = await get(`/reports/plu?from=${today}&to=${today}&format=pdf`).expect(200);
    expect(plu.headers['content-type']).toBe('application/pdf');
    expect((plu.body as Buffer).toString('latin1')).toContain('/MediaBox [0 0 841.89 595.28]');
    const pluText = pdfText(plu.body as Buffer);
    for (const label of ['PLU REPORT', 'TEMPLATE LTD', 'TIN:', 'Item Name', 'Item Code', 'Unit Price', 'Tax Rate', 'Sold Quantity', 'Remain Quantity', 'Report item', '1,180.00', '18%', 'Generated on:']) expect(pluText, label).toContain(label);

    const sales = await get(`/reports/detailed/sales?from=${today}&to=${today}&format=pdf`).expect(200);
    const salesText = pdfText(sales.body as Buffer);
    for (const label of ['SALES REPORT', 'Buyer TIN', 'Buyer Name', 'Receipt Number', 'Invoice Date', 'Total Amount', 'Items', 'VAT', 'Receipt Type', 'Payment Method', '788282673', 'Steven Nzeyimana', 'Report item x 2', 'Sale', 'Refund', 'MOBILE MONEY', 'Total Sales']) expect(salesText, label).toContain(label);
    // 3540 + 2360 − 1180 = 4720 net sales, 720 VAT.
    expect(salesText).toContain('4,720.00');
    expect(salesText).toContain('720.00');

    const purchases = pdfText((await get(`/reports/detailed/purchases?from=${today}&to=${today}&format=pdf`).expect(200)).body as Buffer);
    for (const label of ['Purchases REPORT', 'Supplier TIN', 'Supplier Name', 'Invoice Number', 'Request Date', 'Total Item', '999909695', 'TESTING COMPANY 14 LTD', '2440932811', '9,000', `Report item=>${item.itemCd}=>1U`]) expect(purchases, label).toContain(label);

    const imports = pdfText((await get(`/reports/detailed/imports?from=${today}&to=${today}&format=pdf`).expect(200)).body as Buffer);
    for (const label of ['Imports REPORT', 'Declaration', 'Quantity', 'Supplier name', 'Agent name', 'Foreign', 'C1416-2020-KESCT', 'RECT TUBE 80*40*1.12MM*6MTR', '32002', 'KGM', 'DOSHI & CO HARD WARE LTD-SPD', 'CARE CLEARING AND FREIGHT', '25296', 'USD', 'Last request date: not pulled from RRA yet']) expect(imports, label).toContain(label);

    // Once RRA was asked, the reports say from which request date.
    await prisma.syncState.createMany({ data: [`purchases:${setup.hq.id}`, `imports:${setup.hq.id}`].map((kind) => ({ kind, lastReqDt: '20261215183000', lastSyncAt: new Date(), lastResultCd: '000' })) });
    expect(pdfText((await get(`/reports/detailed/purchases?from=${today}&to=${today}&format=pdf`).expect(200)).body as Buffer)).toContain('Last request date: 2026-12-15 18:30:00');
    expect(pdfText((await get(`/reports/detailed/imports?from=${today}&to=${today}&format=pdf`).expect(200)).body as Buffer)).toContain('Last request date: 2026-12-15 18:30:00');
    expect(pdfText(sales.body as Buffer)).not.toContain('Last request date');

    // Other detailed kinds keep their table PDF; CSV and Excel are unchanged.
    expect((await get(`/reports/detailed/stock?from=${today}&to=${today}&format=pdf`).expect(200)).headers['content-type']).toBe('application/pdf');
    expect((await get(`/reports/detailed/sales?from=${today}&to=${today}&format=csv`).expect(200)).headers['content-type']).toContain('text/csv');
  });

  it('a long list continues on the next page with the header repeated', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => [String(i + 1), `Item number ${i + 1}`]);
    const pdf = await renderListPdf({ title: 'PLU REPORT', tradeName: 'LONG LTD', tin: '1', dateRange: '2026-12-01 - 2026-12-02', columns: [{ label: 'No', weight: 1 }, { label: 'Item Name', weight: 5 }], rows, generatedAt: new Date() });
    const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThan(1);
    const text = pdfText(pdf);
    expect((text.match(/Item Name/g) ?? []).length).toBe(pages);
    expect(text).toContain('Item number 80');
  });
});
