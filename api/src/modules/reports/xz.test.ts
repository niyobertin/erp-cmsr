import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { businessDay } from './xz.service.js';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { verify } from '../journal/journal.service.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
const counters = new Map<string, number>();
function signing(body: Record<string, unknown>) {
  const next = (key: string) => {
    const value = (counters.get(key) ?? 0) + 1;
    counters.set(key, value);
    return value;
  };
  return vsdcOk({ rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`), intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: next('total'), vsdcRcptPbctDate: '20261210100000', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, signing);
  setup = await createCompanyWithDevice(vsdc.url, 'XZ TEST LTD');
  setup = await createCompanyWithDevice(vsdc.url, 'XZ TEST LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Report item', defaultPrice: '1180', taxTyCd: 'B' });
  await stockIn(setup, [{ itemId: item.id, qty: 100 }]);
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

const sell = async (qty: number, amount: string, path = '/api/v1/sales/invoices') =>
  (await request(app).post(path).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty }], payments: [{ methodCd: '01', amount }] }).expect(201)).body.invoice as { id: string };
const x = () => request(app).get('/api/v1/reports/x').set(setup.admin.auth);
const z = () => request(app).post('/api/v1/reports/z').set(setup.admin.auth);
let day = 0;
/** As if it were the next business day: the last Z no longer closes "today". */
const nextDay = () => vi.spyOn(businessDay, 'today').mockReturnValue(`2099-01-${String(++day).padStart(2, '0')}`);

describe('X and Z reports (CMSR-76, T20)', () => {
  it('X reconciles with the signed receipts and changes nothing; the first Z numbers the period', async () => {
    const s1 = await sell(2, '2360');
    await sell(1, '1180');
    await request(app)
      .post(`/api/v1/sales/invoices/${s1.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one', recipientName: 'Jean', payments: [{ methodCd: '01', amount: 1180 }] })
      .expect(201);

    const before = (await x().expect(200)).body;
    const d = before.data;
    expect(d).toMatchObject({ reportType: 'X', nsTotal: '3540.00', nsCount: 2, nrTotal: '1180.00', nrCount: 1, itemsSold: '3', mrc: 'WIS01006230', incompleteSales: 0 });
    expect(d.tradeName).toBe('XZ TEST LTD');
    expect(d.nsTotalByGroup.B).toBe('3540.00');
    const taxB = d.taxByRate.find((row: { label: string }) => row.label.startsWith('B '));
    expect(taxB).toEqual({ label: 'B 18%', sales: '540.00', refunds: '180.00' });
    expect(d.paymentsByMethod).toEqual([{ methodCd: '01', methodName: 'CASH', sales: '3540.00', refunds: '1180.00' }]);
    expect(before.printedText).toContain('CASH');
    expect(before.printedText).not.toContain('Method 01');
    expect(d.copies).toEqual({ count: 0, amount: '0.00' });
    expect(before.printedText).toContain('X REPORT');
    expect(before.printedText).toContain('3,540.00');
    // Independent reconciliation from the invoices of the device.
    const rows = await prisma.salesInvoice.findMany({ where: { deviceId: setup.device.id, status: { in: ['APPROVED', 'REFUNDED'] } } });
    const sales = rows.filter((r) => r.receiptType === 'SALE').reduce((sum, r) => sum + Number(r.totAmt), 0);
    expect(Number(d.nsTotal)).toBe(sales);
    // X is repeatable and resets nothing.
    expect((await x().expect(200)).body.data.nsTotal).toBe('3540.00');
    expect(await prisma.zReport.count({ where: { deviceId: setup.device.id } })).toBe(0);

    const first = (await z().expect(201)).body;
    expect(first).toMatchObject({ reportNo: 1 });
    expect(first.data).toMatchObject({ reportType: 'Z', reportNo: 1, nsTotal: '3540.00', nsCount: 2 });
    expect(first.printedText).toContain('Z REPORT # 1');
    // Receipts issued so far carried rptNo 1; those after the Z carry 2.
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: s1.id } })).zReportNo).toBe(1);
    const later = await sell(1, '1180');
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: later.id } })).zReportNo).toBe(2);
    // The next X starts after the Z: only the new receipt.
    expect((await x().expect(200)).body.data).toMatchObject({ nsTotal: '1180.00', nsCount: 1, nrCount: 0 });
  });

  it('a skipped day is covered by the next Z; reports are stored, journaled and immutable', async () => {
    const [first] = await prisma.zReport.findMany({ where: { deviceId: setup.device.id }, orderBy: { reportNo: 'asc' } });
    await sell(1, '1180'); // two receipts since the Z #1: the "next day" sales are never closed separately
    // Once per business day: today already has its Z.
    expect((await z().expect(409)).body.error.code).toBe('Z_ALREADY_TAKEN');
    nextDay();
    const second = (await z().expect(201)).body;
    expect(second.reportNo).toBe(2);
    expect(second.periodFrom).toBe(first!.periodTo.toISOString());
    expect(second.data).toMatchObject({ nsCount: 2, nsTotal: '2360.00' });

    const fetched = (await request(app).get('/api/v1/reports/z/2').set(setup.admin.auth).expect(200)).body;
    expect(fetched.printedText).toBe(second.printedText);
    await request(app).get('/api/v1/reports/z/9').set(setup.admin.auth).expect(404);
    expect((await request(app).get('/api/v1/reports/z').set(setup.admin.auth).expect(200)).body).toMatchObject({ total: 2 });

    const entries = await prisma.electronicJournal.findMany({ where: { deviceId: setup.device.id, label: 'Z' }, orderBy: { id: 'asc' } });
    expect(entries.map((e) => e.text)).toContain(second.printedText);
    expect((await verify(setup.device.id)).ok).toBe(true);
    await expect(prisma.zReport.update({ where: { id: second.id }, data: { printedText: 'x' } })).rejects.toThrow(/cannot be changed/);
    await expect(prisma.zReport.delete({ where: { id: second.id } })).rejects.toThrow(/cannot be changed/);
  });

  it('a sale the VSDC signs after a Z was closed is counted by the next report, not by none', async () => {
    nextDay();
    await z().expect(201); // start from a closed period
    vsdc.down(SAVE_SALES_PATH);
    const key = randomUUID();
    const post = () => request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', key).send({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '1180' }] });
    await post().expect(503);
    nextDay();
    const closed = (await z().expect(201)).body; // closed while that sale still waits for its signature
    expect(closed.data).toMatchObject({ nsCount: 0, incompleteSales: 1 });

    vsdc.reply(SAVE_SALES_PATH, signing);
    await post().expect(201);
    expect((await x().expect(200)).body.data).toMatchObject({ nsCount: 1, nsTotal: '1180.00' });
    nextDay();
    expect((await z().expect(201)).body.data).toMatchObject({ nsCount: 1, nsTotal: '1180.00' });
    nextDay();
    expect((await z().expect(201)).body.data).toMatchObject({ nsCount: 0 }); // and only once
  });

  it('printing an X report writes it to the electronic journal; creating needs reports.xz, reading also reports.all', async () => {
    await request(app).post('/api/v1/reports/x/print').set(setup.admin.auth).expect(200);
    expect(await prisma.electronicJournal.count({ where: { deviceId: setup.device.id, label: 'X' } })).toBe(1);
    const noXz = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/reports/x').set({ ...noXz.auth, 'x-branch-id': setup.hq.id }).expect(403);
    const accountant = await createTestUser({ roleId: setup.roles.Accountant, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/reports/x').set({ ...accountant.auth, 'x-branch-id': setup.hq.id }).expect(200);
    await request(app).post('/api/v1/reports/z').set({ ...accountant.auth, 'x-branch-id': setup.hq.id }).expect(403);
  });

  it('X can be limited to chosen Kigali days, Z-closed or not, and the Z list to the days they were taken', async () => {
    const today = toKigaliIsoDate(new Date());
    const rows = await prisma.salesInvoice.findMany({ where: { deviceId: setup.device.id, salesType: 'NORMAL', receiptType: 'SALE', status: { in: ['APPROVED', 'REFUNDED'] } } });
    const onToday = (await x().query({ from: today, to: today }).expect(200)).body.data;
    expect(onToday.nsCount).toBe(rows.length); // Z reports do not hide the day's receipts
    expect((await x().query({ from: '2020-01-01', to: '2020-01-02' }).expect(200)).body.data).toMatchObject({ nsCount: 0, nsTotal: '0.00' });
    await x().query({ from: today, to: '2020-01-01' }).expect(400);
    await x().query({ from: '2026-13-40' }).expect(400);
    const list = (query: object) => request(app).get('/api/v1/reports/z').query(query).set(setup.admin.auth).expect(200);
    expect((await list({ from: today, to: today })).body.total).toBeGreaterThan(0);
    expect((await list({ to: '2020-01-01' })).body.total).toBe(0);
  });
});
