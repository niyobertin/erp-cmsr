import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { closedPort, startFakePrinter } from '../../test/fakePrinter.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let printer: Awaited<ReturnType<typeof startFakePrinter>>;
let counters: Map<string, number>;

const indexOf = (haystack: Buffer, needle: number[]) =>
  haystack.findIndex((_, index) =>
    needle.every((byte, offset) => haystack[index + offset] === byte),
  );

function signing() {
  return (body: Record<string, unknown>) => {
    const next = (key: string) => {
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return counters.get(key)!;
    };
    return vsdcOk({
      rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`),
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: next('total'),
      vsdcRcptPbctDate: '20260709120305',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

async function sell(): Promise<string> {
  const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
  await stockIn(setup, [{ itemId: item.id, qty: 5 }]);
  const response = await request(app)
    .post('/api/v1/sales/invoices')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '1000' }] })
    .expect(201);
  return response.body.invoice.id as string;
}

/** A default printer for the branch, replacing any previous default. */
async function useDefaultPrinter(options: { host?: string; port?: number; width?: 58 | 80 } = {}) {
  await prisma.printer.updateMany({ where: { branchId: setup.hq.id }, data: { isDefault: false } });
  return prisma.printer.create({
    data: {
      companyId: setup.company.id,
      branchId: setup.hq.id,
      name: `Printer ${randomUUID().slice(0, 6)}`,
      host: options.host ?? printer.host,
      port: options.port ?? printer.port,
      width: options.width ?? 80,
      isDefault: true,
    },
  });
}

const print = (id: string, body: Record<string, unknown> = {}) =>
  request(app).post(`/api/v1/sales/invoices/${id}/print`).set(setup.admin.auth).send(body);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'PRINT FLOW LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
  printer = await startFakePrinter();
});
beforeEach(() => {
  counters = new Map();
  vsdc.reply(SAVE_SALES_PATH, signing());
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster'])
    vsdc.reply(path, () => vsdcOk(null));
});
afterAll(async () => {
  await printer.close();
  await vsdc.close();
  await prisma.$disconnect();
});

describe('POST /sales/invoices/:id/print (CMSR-61)', () => {
  it('prints the journaled receipt once as ESC/POS and records the first print', async () => {
    const configured = await useDefaultPrinter();
    const id = await sell();
    printer.reset();

    const response = await print(id).expect(200);
    expect(response.body).toEqual({
      transport: 'NETWORK',
      printedAt: expect.any(String),
      printer: { id: configured.id, name: configured.name },
    });
    await printer.waitForJob();
    const bytes = printer.bytes();
    expect([...bytes.slice(0, 8)]).toEqual([0x1b, 0x40, 0x1b, 0x61, 0x00, 0x1b, 0x21, 0x00]);
    expect(bytes.toString('latin1')).toContain('TOTAL');
    expect(indexOf(bytes, [0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41])).toBeGreaterThan(0); // GS ( k: QR model
    expect([...bytes.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]); // GS V B 0: cut

    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
    expect(invoice.printedAt).not.toBeNull();
    expect(invoice.printedOnPrinterId).toBe(configured.id);
    expect(invoice.printClaimedAt).toBeNull();
    const audit = await prisma.auditLog.findFirst({
      where: { entity: 'SalesInvoice', entityId: id, action: 'EXPORT' },
    });
    expect(audit).toMatchObject({
      after: expect.objectContaining({ transport: 'NETWORK', printerId: configured.id }),
    });

    // The original is printed at most once; reprints are copies (step 37).
    await print(id)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('ALREADY_PRINTED'));
    // The PDF is the original too: after a print it is refused.
    await request(app)
      .get(`/api/v1/sales/invoices/${id}/receipt.pdf`)
      .set(setup.admin.auth)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('ALREADY_PRINTED'));
  });

  it('marks the first print when the browser prints it', async () => {
    const id = await sell();
    const response = await print(id, { transport: 'BROWSER' }).expect(200);
    expect(response.body.transport).toBe('BROWSER');
    expect(response.body.format).toBe('MM80');
    expect(response.body.printer).toBeNull();
    expect(response.body.receiptHtml).toContain('data:image/png;base64');
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
    expect(invoice.printedAt).not.toBeNull();
    expect(invoice.printedOnPrinterId).toBeNull();
    await print(id, { transport: 'BROWSER' }).expect(409);
  });

  it('renders the A4 and 80 mm invoice templates from the invoice data, with the logos and QR', async () => {
    const a4Id = await sell();
    const a4 = await print(a4Id, { transport: 'BROWSER', format: 'A4' }).expect(200);
    expect(a4.body.format).toBe('A4');
    const a4Html = a4.body.receiptHtml as string;
    expect(a4Html).toContain('@page{size:A4');
    expect(a4Html).toContain('PRINT FLOW LTD');
    expect(a4Html).toContain('KN 1 St.');
    expect(a4Html).toContain('INVOICE TO');
    expect(a4Html).toContain('Item Code');
    expect(a4Html).toContain('SDC INFORMATION');
    // RRA EBM badge + QR as data URLs; this company has no logo of its own, so no other image is printed.
    expect((a4Html.match(/data:image\/png;base64/g) ?? []).length).toBe(2);

    const mmId = await sell();
    const mm = await print(mmId, { transport: 'BROWSER', format: 'MM80' }).expect(200);
    expect(mm.body.format).toBe('MM80');
    const mmHtml = mm.body.receiptHtml as string;
    expect(mmHtml).toContain('@page{size:80mm');
    expect(mmHtml).toContain('PRINT FLOW LTD');
    expect(mmHtml).toContain('ITEMS NUMBER');
  });

  it('downloads the original once, as an A4 or 80 mm PDF', async () => {
    let id = '';
    const download = (format: 'A4' | 'MM80') =>
      request(app)
        .get(`/api/v1/sales/invoices/${id}/receipt.pdf?format=${format}`)
        .set(setup.admin.auth)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);

    for (const [format, suffix] of [
      ['A4', 'A4'],
      ['MM80', '80mm'],
    ] as const) {
      id = await sell();
      const response = await download(format);
      expect(response.headers['content-type']).toBe('application/pdf');
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="invoice-NS-${(await prisma.salesInvoice.findUniqueOrThrow({ where: { id } })).invcNo}-${suffix}.pdf"`,
      );
      expect((response.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect((response.body as Buffer).length).toBeGreaterThan(1000);
      expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id } })).printedAt).not.toBeNull();
    }

    // The original is handed over once: no second download, in either format, and no print.
    for (const format of ['A4', 'MM80'] as const) {
      await request(app)
        .get(`/api/v1/sales/invoices/${id}/receipt.pdf?format=${format}`)
        .set(setup.admin.auth)
        .expect(409)
        .expect((res) => expect(res.body.error.code).toBe('ALREADY_PRINTED'));
    }
    await print(id).expect(409);
  });

  it('refuses to print without a default printer, and when the receipt is too wide for the paper', async () => {
    const id = await sell();
    await prisma.printer.updateMany({
      where: { branchId: setup.hq.id },
      data: { isDefault: false },
    });
    await print(id)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('PRINTER_NOT_CONFIGURED'));

    const narrow = await useDefaultPrinter({ width: 58 });
    await print(id)
      .expect(422)
      .expect((res) => {
        expect(res.body.error.code).toBe('PRINTER_WIDTH_MISMATCH');
        expect(res.body.error.details).toMatchObject({
          printerId: narrow.id,
          columns: 48,
          printerColumns: 40,
        });
      });
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
    expect(invoice.printedAt).toBeNull();
  });

  it('releases the invoice when the printer is unreachable, so the first print can be retried', async () => {
    const dead = await useDefaultPrinter({ port: await closedPort() });
    const id = await sell();
    await print(id)
      .expect(502)
      .expect((res) => expect(res.body.error.code).toBe('PRINTER_UNREACHABLE'));
    const afterFailure = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
    expect(afterFailure.printedAt).toBeNull();
    expect(afterFailure.printClaimedAt).toBeNull();

    await prisma.printer.update({ where: { id: dead.id }, data: { port: printer.port } });
    printer.reset();
    await print(id).expect(200);
    await printer.waitForJob();
    expect(printer.jobs()).toBe(1);
  });

  it('never prints an original twice after an expired print lease', async () => {
    await useDefaultPrinter();
    const id = await sell();
    printer.reset();
    await prisma.salesInvoice.update({
      where: { id },
      data: { printClaimedAt: new Date(Date.now() - 120_000) },
    });
    await print(id)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('ALREADY_PRINTED'));
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
    expect(invoice.printedAt).not.toBeNull();
    expect(printer.jobs()).toBe(0);
  });

  it('answers PRINT_IN_PROGRESS while another till holds the lease', async () => {
    await useDefaultPrinter();
    const id = await sell();
    printer.reset();
    await prisma.salesInvoice.update({ where: { id }, data: { printClaimedAt: new Date() } });
    await print(id)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('PRINT_IN_PROGRESS'));
    expect(printer.jobs()).toBe(0);
  });

  it('refuses an invoice that the VSDC did not sign', async () => {
    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '999'));
    await useDefaultPrinter();
    printer.reset();
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
    await stockIn(setup, [{ itemId: item.id, qty: 5 }]);
    const failed = await request(app)
      .post('/api/v1/sales/invoices')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ itemId: item.id, qty: 1 }],
        payments: [{ methodCd: '01', amount: '1000' }],
      })
      .expect(502);
    const id = (failed.body.error.details as { invoiceId: string }).invoiceId;
    await print(id)
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('RECEIPT_NOT_AVAILABLE'));
    expect(printer.jobs()).toBe(0);
  });
});
