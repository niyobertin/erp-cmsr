import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
const counters = new Map<string, number>();
const today = toKigaliIsoDate();
const get = (path: string, auth: Record<string, string> = setup.admin.auth) => request(app).get(`/api/v1/reports/detailed/${path}`).set(auth);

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
  setup = await createCompanyWithDevice(vsdc.url, 'DETAILED TEST LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Detail item', defaultPrice: '1180', taxTyCd: 'B' });
  await stockIn(setup, [{ itemId: item.id, qty: 100 }]);
  const sale = async (qty: number) =>
    (await request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty }], payments: [{ methodCd: '01', amount: 1180 * qty }] }).expect(201)).body.invoice as { id: string };
  const first = await sale(2);
  await sale(1);
  await request(app)
    .post(`/api/v1/sales/invoices/${first.id}/refund`)
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one', recipientName: 'Jean', payments: [{ methodCd: '01', amount: 1180 }] })
    .expect(201);
  // Purchases: 5,900 incl. 900 VAT, and a return of 1,180 incl. 180 VAT.
  const base = { companyId: setup.company.id, branchId: setup.hq.id, supplierName: 'Supplier Ltd', purchasedAt: new Date(), status: 'APPROVED' as const, spplrTin: '123456789' };
  await prisma.purchase.create({ data: { ...base, purchaseNo: 'P-1', totalAmount: '5900.00', totTaxAmt: '900.00', totTaxblAmt: '5900.00', receiptTypeCd: 'P' } });
  await prisma.purchase.create({ data: { ...base, purchaseNo: 'P-2', totalAmount: '1180.00', totTaxAmt: '180.00', totTaxblAmt: '1180.00', receiptTypeCd: 'R' } });
  await prisma.importItem.create({ data: { companyId: setup.company.id, branchId: setup.hq.id, taskCd: 'T1', dclDe: today.replace(/-/g, ''), itemSeq: 1, dclNo: 'DCL-1', hsCd: '1006', itemName: 'Rice import', qty: '100', statusCd: '2', landedCost: '250000.00' } });
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('detailed reports (CMSR-78, T26)', () => {
  it('sales: refunds are negative and the totals reconcile with the invoices', async () => {
    const res = (await get(`sales?from=${today}&to=${today}`).expect(200)).body;
    expect(res.rows.map((r: { type: string }) => r.type)).toEqual(['NS', 'NS', 'NR']);
    expect(res.rows[2]).toMatchObject({ total: '-1180.00', vat: '-180.00', net: '-1000.00' });
    expect(res.totals).toEqual({ net: '2000.00', vat: '360.00', total: '2360.00' });
    const invoices = await prisma.salesInvoice.findMany({ where: { companyId: setup.company.id, status: { in: ['APPROVED', 'REFUNDED'] } } });
    const net = invoices.reduce((sum, inv) => sum + Number(inv.totAmt) * (inv.receiptType === 'REFUND' ? -1 : 1), 0);
    expect(Number(res.totals.total)).toBe(net);
    expect((await get(`sales?from=${today}&to=${today}&q=nobody`).expect(200)).body.rows).toEqual([]);
  });

  it('purchases and the VAT summary: output vs input VAT per period', async () => {
    const purchases = (await get(`purchases?from=${today}&to=${today}`).expect(200)).body;
    expect(purchases.rows.map((r: { type: string }) => r.type)).toEqual(['Purchase', 'Return']);
    expect(purchases.totals).toEqual({ net: '4000.00', vat: '720.00', total: '4720.00' });
    const vat = (await get(`vat?from=${today}&to=${today}&groupBy=day`).expect(200)).body;
    expect(vat.rows).toEqual([{ period: today, outTaxable: '2000.00', outVat: '360.00', inTaxable: '4000.00', inVat: '720.00', payable: '-360.00' }]);
    const month = (await get(`vat?from=${addDaysIso(today, -20)}&to=${today}`).expect(200)).body;
    expect(month.totals).toMatchObject({ outVat: '360.00', inVat: '720.00', payable: '-360.00' });
  });

  it('stock, items and imports', async () => {
    const stock = (await get(`stock?from=${today}&to=${today}&itemId=${item.id}`).expect(200)).body;
    expect(stock.rows.length).toBeGreaterThan(0);
    expect(stock.rows[0]).toMatchObject({ itemCd: item.itemCd, qtyIn: '100.000' });
    const items = (await get('items?q=Detail').expect(200)).body;
    expect(items.rows).toEqual([expect.objectContaining({ name: 'Detail item', price: '1180.00', stock: '98.000', active: 'Yes' })]);
    const imports = (await get(`imports?from=${today}&to=${today}`).expect(200)).body;
    expect(imports.rows).toEqual([expect.objectContaining({ dclNo: 'DCL-1', status: 'Unmapped', landed: '250000.00' })]);
    expect(imports.totals).toEqual({ qty: '100.00', landed: '250000.00' });
  });

  it('exports the same table as CSV, Excel and PDF, audited, and only for reports.all / audit.view', async () => {
    const csv = await get(`sales?from=${today}&to=${today}&format=csv`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain(`sales-${today}-${today}.csv`);
    const text = csv.text.replace(new RegExp(`^${String.fromCharCode(0xfeff)}`), '');
    expect(text.split('\r\n')[0]).toBe('Date,Invoice no.,SDC receipt no.,Type,Customer,TIN,Payment,Excl. VAT,VAT,Total');
    expect(text).toContain('Total,,,,,,,2000.00,360.00,2360.00');
    const binary = (path: string) =>
      get(path)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
    const xls = await binary(`sales?from=${today}&to=${today}&format=xls`);
    expect(xls.headers['content-type']).toContain('ms-excel');
    expect((xls.body as Buffer).toString('utf8')).toContain('<Workbook');
    const pdf = await binary(`sales?from=${today}&to=${today}&format=pdf`);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect(await prisma.auditLog.count({ where: { action: 'EXPORT', entity: 'Report' } })).toBeGreaterThanOrEqual(3);

    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await get('sales', { ...cashier.auth, 'x-branch-id': setup.hq.id }).expect(403);
    await get('nonsense').expect(400);
  });
});
