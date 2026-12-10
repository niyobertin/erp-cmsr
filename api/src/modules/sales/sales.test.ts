import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { verify } from '../journal/journal.service.js';
import { SAVE_SALES_PATH } from './sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let counters: Map<string, number>;

/** saveSales like the VSDC: counters per label and total, sample signature fields. */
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

const post = (body: Record<string, unknown>, auth = setup.admin.auth, key: string = randomUUID()) =>
  request(app).post('/api/v1/sales/invoices').set(auth).set('Idempotency-Key', key).send(body);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'SALES FLOW LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
  await prisma.branch.update({
    where: { id: setup.hq.id },
    data: { topMessage: 'Shop with us', bottomMessage: 'Welcome' },
  });
});
beforeEach(() => {
  counters = new Map();
  vsdc.reply(SAVE_SALES_PATH, signing());
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster'])
    vsdc.reply(path, () => vsdcOk(null));
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('POST /sales/invoices: normal sale (CMSR-50)', () => {
  it('T06: signs the sample sale and sends exactly the saveSales JSON of the issue', async () => {
    const unit = await createSaleItem(setup.company.id, {
      name: 'OutDoorUnit',
      itemClsCd: '5059690800',
      defaultPrice: '200000',
    });
    const cable = await createSaleItem(setup.company.id, {
      name: 'NetworkCable',
      itemClsCd: '5059690800',
      defaultPrice: '50000',
    });
    await stockIn(setup, [
      { itemId: unit.id, qty: 5 },
      { itemId: cable.id, qty: 5 },
    ]);
    const response = await post({
      custTin: '999999992',
      custName: 'RRA',
      purchaseCode: '123456',
      lines: [
        { itemId: unit.id, qty: 1 },
        { itemId: cable.id, qty: 1 },
      ],
      payments: [{ methodCd: '01', amount: '250000' }],
    }).expect(201);

    const sent = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: setup.admin.user.id } });
    const invcNo = response.body.invoice.invcNo as number;
    expect(sent).toStrictEqual({
      tin: setup.company.tin,
      bhfId: '00',
      invcNo,
      orgInvcNo: 0,
      custTin: '999999992',
      prcOrdCd: '123456',
      custNm: 'RRA',
      salesTyCd: 'N',
      rcptTyCd: 'S',
      pmtTyCd: '01',
      salesSttsCd: '02',
      cfmDt: expect.stringMatching(/^\d{14}$/),
      salesDt: expect.stringMatching(/^\d{8}$/),
      stockRlsDt: sent.cfmDt,
      cnclReqDt: null,
      cnclDt: null,
      rfdDt: null,
      rfdRsnCd: null,
      totItemCnt: 2,
      taxblAmtA: 0,
      taxblAmtB: 250000,
      taxblAmtC: 0,
      taxblAmtD: 0,
      taxRtA: 0,
      taxRtB: 18,
      taxRtC: 0,
      taxRtD: 0,
      taxAmtA: 0,
      taxAmtB: 38135.59,
      taxAmtC: 0,
      taxAmtD: 0,
      totTaxblAmt: 250000,
      totTaxAmt: 38135.59,
      totAmt: 250000,
      prchrAcptcYn: 'N',
      remark: null,
      regrId: user.username,
      regrNm: user.fullName || user.username,
      modrId: user.username,
      modrNm: user.fullName || user.username,
      receipt: {
        custTin: '999999992',
        custMblNo: null,
        rptNo: 1,
        trdeNm: 'SALES FLOW LTD',
        adrs: 'KN 1 St.',
        topMsg: 'Shop with us',
        btmMsg: 'Welcome',
        prchrAcptcYn: 'N',
      },
      itemList: [
        {
          itemSeq: 1,
          itemCd: unit.itemCd,
          itemClsCd: '5059690800',
          itemNm: 'OutDoorUnit',
          bcd: null,
          pkgUnitCd: 'NT',
          pkg: 1,
          qtyUnitCd: 'U',
          qty: 1,
          prc: 200000,
          splyAmt: 200000,
          dcRt: 0,
          dcAmt: 0,
          isrccCd: null,
          isrccNm: null,
          isrcRt: null,
          isrcAmt: null,
          taxTyCd: 'B',
          taxblAmt: 200000,
          taxAmt: 30508.47,
          totAmt: 200000,
        },
        {
          itemSeq: 2,
          itemCd: cable.itemCd,
          itemClsCd: '5059690800',
          itemNm: 'NetworkCable',
          bcd: null,
          pkgUnitCd: 'NT',
          pkg: 1,
          qtyUnitCd: 'U',
          qty: 1,
          prc: 50000,
          splyAmt: 50000,
          dcRt: 0,
          dcAmt: 0,
          isrccCd: null,
          isrccNm: null,
          isrcRt: null,
          isrcAmt: null,
          taxTyCd: 'B',
          taxblAmt: 50000,
          taxAmt: 7627.12,
          totAmt: 50000,
        },
      ],
    });

    // Signed, journaled, stocked, printable.
    const invoice = response.body.invoice;
    expect(invoice).toMatchObject({
      status: 'APPROVED',
      label: 'NS',
      custTin: '999999992',
      purchaseCode: '123456',
      signature: { rcptNo: 1, totRcptNo: 1, sdcId: 'SDC010000005' },
    });
    expect(response.body.receiptText).toContain('RECEIPT NUMBER:');
    expect(response.body.receiptText).toContain('1/1 NS');
    expect(response.body.receiptText).toContain('GZGG-IZLY-TJSS-D7YL-YLGI-IG6F-CY');
    expect(response.body.receiptText).toContain('Client ID: 999999992');
    expect(response.body.receiptHtml).toContain('data:image/png;base64');
    const entry = await prisma.electronicJournal.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });
    expect(entry.text).toBe(response.body.receiptText);
    expect((await verify(setup.device.id)).ok).toBe(true);
    const movement = await prisma.stockMovement.findFirstOrThrow({
      where: { sourceType: 'SALE', sourceId: invoice.id },
      include: { lines: true },
    });
    expect(movement).toMatchObject({ sarTyCd: '11', custTin: '999999992', custNm: 'RRA' });
    const outbox = await prisma.outbox.findMany({
      where: { sourceId: movement.id },
      orderBy: { id: 'asc' },
    });
    expect(outbox.map((row) => row.endpoint)).toEqual([
      '/stock/saveStockItems',
      '/stockMaster/saveStockMaster',
      '/stockMaster/saveStockMaster',
    ]);
    expect(outbox[1]!.dependsOn).toBe(outbox[0]!.id);
    const detail = await request(app)
      .get(`/api/v1/sales/invoices/${invoice.id}`)
      .set(setup.admin.auth)
      .expect(200);
    expect(detail.body).toMatchObject({
      journalEntryId: entry.id.toString(),
      receiptText: response.body.receiptText,
    });
    const pdf = await request(app)
      .get(`/api/v1/sales/invoices/${invoice.id}/receipt.pdf`)
      .set(setup.admin.auth)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      `attachment; filename="invoice-NS-${invoice.invcNo}-A4.pdf"`,
    );
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('T07: mixed A/B/D lines with a saved customer, price group and discount', async () => {
    const bread = await createSaleItem(setup.company.id, {
      name: 'Plain Bread',
      taxTyCd: 'A',
      defaultPrice: '1000',
    });
    const cheese = await createSaleItem(setup.company.id, {
      name: 'Gouda cheese',
      taxTyCd: 'B',
      defaultPrice: '35000',
      priceL2: '33600',
      qtyUnitCd: 'U',
    });
    const water = await createSaleItem(setup.company.id, {
      name: 'Water',
      taxTyCd: 'D',
      defaultPrice: '500',
    });
    await stockIn(setup, [
      { itemId: bread.id, qty: 10 },
      { itemId: cheese.id, qty: 10 },
      { itemId: water.id, qty: 10 },
    ]);
    const customer = await prisma.customer.create({
      data: {
        companyId: setup.company.id,
        custNo: '000000101',
        tin: '107397100',
        name: 'ERIRWANDA',
        isBusiness: true,
        priceGroup: 2,
        mobile: '0788000111',
      },
    });
    const response = await post({
      customerId: customer.id,
      purchaseCode: 'XY9876',
      lines: [
        { itemId: bread.id, qty: 1 },
        { itemId: cheese.id, qty: '0.200', discountRate: 25 },
        { itemId: water.id, qty: 2 },
      ],
      payments: [
        { methodCd: '06', amount: '5000', reference: 'MOMO-1' },
        { methodCd: '01', amount: '3000' },
      ],
    }).expect(201);
    expect(response.body.invoice.totals).toMatchObject({
      taxblAmtA: '1000.00',
      taxblAmtB: '5040.00',
      taxblAmtD: '1000.00',
      taxAmtB: '768.81',
      totAmt: '7040.00',
      totDiscount: '1680.00',
    });
    expect(response.body.change).toBe('960.00');
    expect(response.body.invoice.payments).toEqual([
      { methodCd: '06', amount: '5000.00', reference: 'MOMO-1' },
      { methodCd: '01', amount: '2040.00', reference: null },
    ]);
    expect(response.body.invoice).toMatchObject({
      paymentTypeCd: '06',
      customerId: customer.id,
      custName: 'ERIRWANDA',
      custMobile: '0788000111',
    });
    const sent = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    expect(sent).toMatchObject({
      custTin: '107397100',
      prcOrdCd: 'XY9876',
      pmtTyCd: '06',
      taxblAmtA: 1000,
      taxblAmtD: 1000,
      taxAmtB: 768.81,
      totAmt: 7040,
    });
    expect((sent.itemList as { prc: number; dcRt: number; dcAmt: number }[])[1]).toMatchObject({
      prc: 33600,
      dcRt: 25,
      dcAmt: 1680,
    });
    expect(response.body.receiptText).toContain('TOTAL A-EX');
    expect(response.body.receiptText).toContain('TOTAL D');
  });

  it('never signs twice: the same key returns the same invoice; another body is refused', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1180' });
    await stockIn(setup, [{ itemId: item.id, qty: 10 }]);
    const key = randomUUID();
    const signedBefore = vsdc.bodies(SAVE_SALES_PATH).length;
    const body = {
      lines: [{ itemId: item.id, qty: 1 }],
      payments: [{ methodCd: '01', amount: '1180' }],
    };
    const first = await post(body, setup.admin.auth, key).expect(201);
    const again = await post(body, setup.admin.auth, key).expect(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.invoice.id).toBe(first.body.invoice.id);
    expect(vsdc.bodies(SAVE_SALES_PATH)).toHaveLength(signedBefore + 1);
    const other = await post({ ...body, remark: 'changed' }, setup.admin.auth, key).expect(409);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await post(body, setup.admin.auth, '').expect(400);

    // Double click: two requests with one key at the same time sign once.
    const doubleKey = randomUUID();
    const results = await Promise.all([
      post(body, setup.admin.auth, doubleKey),
      post(body, setup.admin.auth, doubleKey),
    ]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses[0]).toBe(201);
    expect([201, 409]).toContain(statuses[1]);
    expect(vsdc.bodies(SAVE_SALES_PATH)).toHaveLength(signedBefore + 2);
  });

  it('a VSDC refusal (882) leaves the invoice FAILED: nothing printed, journaled or posted', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1180' });
    await stockIn(setup, [{ itemId: item.id, qty: 3 }]);
    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '882'));
    const key = randomUUID();
    const body = {
      custTin: '107397100',
      custName: 'ERIRWANDA',
      purchaseCode: 'BAD123',
      lines: [{ itemId: item.id, qty: 1 }],
      payments: [{ methodCd: '01', amount: '1180' }],
    };
    const refused = await post(body, setup.admin.auth, key).expect(422);
    expect(refused.body.error).toMatchObject({
      code: 'PURCHASE_CODE_INVALID',
      details: { rraResultCd: '882', field: 'prcOrdCd' },
    });
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: refused.body.error.details.invoiceId },
    });
    expect(invoice).toMatchObject({ status: 'FAILED', rraResultCd: '882', idempotencyKey: null });
    expect(await prisma.invoiceSignature.count({ where: { invoiceId: invoice.id } })).toBe(0);
    expect(await prisma.electronicJournal.count({ where: { invoiceId: invoice.id } })).toBe(0);
    expect(await prisma.stockMovement.count({ where: { sourceId: invoice.id } })).toBe(0);
    const noPdf = await request(app)
      .get(`/api/v1/sales/invoices/${invoice.id}/receipt.pdf`)
      .set(setup.admin.auth)
      .expect(409);
    expect(noPdf.body.error.code).toBe('RECEIPT_NOT_AVAILABLE');

    // Fixed code, same cart and key: a new attempt is allowed and signs.
    vsdc.reply(SAVE_SALES_PATH, signing());
    const ok = await post({ ...body, purchaseCode: 'GOOD12' }, setup.admin.auth, key).expect(201);
    expect(ok.body.invoice.invcNo).toBeGreaterThan(invoice.invcNo);
  });

  it('checks before signing what finishing the sale needs (stock type 11 must be an active RRA code)', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '700' });
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    await prisma.code.update({
      where: { cls_cd: { cls: '12', cd: '11' } },
      data: { active: false },
    });
    try {
      const signedBefore = vsdc.bodies(SAVE_SALES_PATH).length;
      const refused = await post({
        lines: [{ itemId: item.id, qty: 1 }],
        payments: [{ methodCd: '01', amount: '700' }],
      }).expect(422);
      expect(refused.body.error.details.field).toBe('sarTyCd');
      expect(vsdc.bodies(SAVE_SALES_PATH)).toHaveLength(signedBefore);
    } finally {
      await prisma.code.update({
        where: { cls_cd: { cls: '12', cd: '11' } },
        data: { active: true },
      });
    }
  });

  it('never loses a signature: a failed second transaction is finished by a retry, not signed again', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '900' });
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    const sign = signing();
    // While the VSDC answers (between Tx A and Tx B), stock type 11 disappears, so Tx B fails.
    vsdc.reply(SAVE_SALES_PATH, async (body) => {
      await prisma.code.update({
        where: { cls_cd: { cls: '12', cd: '11' } },
        data: { active: false },
      });
      return sign(body);
    });
    const key = randomUUID();
    const body = {
      lines: [{ itemId: item.id, qty: 1 }],
      payments: [{ methodCd: '01', amount: '1000' }],
    };
    const signedBefore = vsdc.bodies(SAVE_SALES_PATH).length;
    const failed = await post(body, setup.admin.auth, key).expect(500);
    expect(failed.body.error.code).toBe('SALE_NOT_COMPLETED');
    const pending = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: failed.body.error.details.invoiceId },
    });
    expect(pending).toMatchObject({ status: 'PENDING_SIGNATURE', idempotencyKey: key });
    expect(pending.vsdcResponse).toMatchObject({ resultCd: '000' });
    expect(await prisma.electronicJournal.count({ where: { invoiceId: pending.id } })).toBe(0);

    await prisma.code.update({
      where: { cls_cd: { cls: '12', cd: '11' } },
      data: { active: true },
    });
    vsdc.reply(SAVE_SALES_PATH, signing());
    const finished = await post(body, setup.admin.auth, key).expect(201);
    expect(finished.body.invoice).toMatchObject({ id: pending.id, status: 'APPROVED' });
    expect(finished.body.change).toBe('100.00');
    expect(vsdc.bodies(SAVE_SALES_PATH)).toHaveLength(signedBefore + 1);
    expect(await prisma.electronicJournal.count({ where: { invoiceId: pending.id } })).toBe(1);
  });

  it('VSDC gives no answer: the sale keeps its number, blocks the next receipt, and the same request finishes it', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '500' });
    await stockIn(setup, [{ itemId: item.id, qty: 3 }]);
    vsdc.down(SAVE_SALES_PATH);
    const key = randomUUID();
    const body = { lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '500' }] };
    const response = await post(body, setup.admin.auth, key).expect(503);
    expect(response.body.error).toMatchObject({ code: 'VSDC_NO_ANSWER', details: { retryable: true } });
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: response.body.error.details.invoiceId } });
    expect(invoice).toMatchObject({ status: 'PENDING_SIGNATURE', idempotencyKey: key });
    expect(invoice.vsdcUnansweredAt).not.toBeNull();
    expect(await prisma.stockMovement.count({ where: { sourceId: invoice.id } })).toBe(0);
    expect(await prisma.electronicJournal.count({ where: { invoiceId: invoice.id } })).toBe(0);

    // Counter order: no new receipt on this device while that one waits.
    const blocked = await post(body).expect(409);
    expect(blocked.body.error).toMatchObject({ code: 'VSDC_UNCONFIRMED_RECEIPT', details: { invoiceId: invoice.id } });

    // VSDC back: the same request re-sends the stored saveSales and finishes the same invoice.
    vsdc.reply(SAVE_SALES_PATH, signing());
    const sentBefore = vsdc.bodies(SAVE_SALES_PATH).length;
    const finished = await post(body, setup.admin.auth, key).expect(201);
    expect(finished.body.invoice).toMatchObject({ id: invoice.id, invcNo: invoice.invcNo, status: 'APPROVED' });
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toStrictEqual(invoice.vsdcRequest && { ...(invoice.vsdcRequest as object), tin: setup.company.tin, bhfId: '00' });
    expect(vsdc.bodies(SAVE_SALES_PATH).length).toBe(sentBefore + 1);
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).vsdcUnansweredAt).toBeNull();
    await post(body).expect(201);
  });

  it('blocks over-stock goods before anything is saved; services sell without stock', async () => {
    const scarce = await createSaleItem(setup.company.id, { name: 'Scarce', defaultPrice: '100' });
    await stockIn(setup, [{ itemId: scarce.id, qty: 1 }]);
    const before = await prisma.salesInvoice.count({ where: { branchId: setup.hq.id } });
    const short = await post({
      lines: [{ itemId: scarce.id, qty: 2 }],
      payments: [{ methodCd: '01', amount: '200' }],
    }).expect(422);
    expect(short.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await prisma.salesInvoice.count({ where: { branchId: setup.hq.id } })).toBe(before);
    // Zero-price service (a manager gives the delivery for free) with no stock at all.
    const service = await createSaleItem(setup.company.id, {
      name: 'Delivery',
      itemTyCd: 'SERVICE',
      defaultPrice: '2000',
    });
    const free = await post({
      lines: [
        { itemId: service.id, qty: 1, unitPrice: '0' },
        { itemId: scarce.id, qty: 1 },
      ],
      payments: [{ methodCd: '01', amount: '100' }],
    }).expect(201);
    expect(free.body.invoice.totals.totAmt).toBe('100.00');
  });

  it('checks payments, discounts and price changes', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
    await stockIn(setup, [{ itemId: item.id, qty: 10 }]);
    const lines = [{ itemId: item.id, qty: 1 }];
    expect(
      (await post({ lines, payments: [{ methodCd: '01', amount: '900' }] }).expect(422)).body.error
        .code,
    ).toBe('PAYMENT_TOO_LOW');
    expect(
      (await post({ lines, payments: [{ methodCd: '05', amount: '1200' }] }).expect(422)).body.error
        .code,
    ).toBe('PAYMENT_TOO_HIGH');
    expect((await post({ lines, payments: [] }).expect(422)).body.error.code).toBe(
      'PAYMENT_REQUIRED',
    );
    expect(
      (await post({ lines, payments: [{ methodCd: '99', amount: '1000' }] }).expect(422)).body.error
        .details.field,
    ).toBe('payments.0.methodCd');
    const cashier = await createTestUser({
      companyId: setup.company.id,
      roleId: setup.roles.Cashier,
      branchIds: [setup.hq.id],
    });
    expect(
      (
        await post(
          {
            lines: [{ itemId: item.id, qty: 1, discountRate: 10 }],
            payments: [{ methodCd: '01', amount: '900' }],
          },
          cashier.auth,
        ).expect(403)
      ).body.error.code,
    ).toBe('DISCOUNT_LIMIT_EXCEEDED');
    expect(
      (
        await post(
          {
            lines: [{ itemId: item.id, qty: 1, unitPrice: '800' }],
            payments: [{ methodCd: '01', amount: '800' }],
          },
          cashier.auth,
        ).expect(403)
      ).body.error.code,
    ).toBe('PRICE_OVERRIDE_FORBIDDEN');
    await prisma.appSetting.create({
      data: { companyId: setup.company.id, key: 'maxLineDiscountPct', value: 10 },
    });
    await post(
      {
        lines: [{ itemId: item.id, qty: 1, discountRate: 10 }],
        payments: [{ methodCd: '01', amount: '900' }],
      },
      cashier.auth,
    ).expect(201);
    await prisma.appSetting.deleteMany({
      where: { companyId: setup.company.id, key: 'maxLineDiscountPct' },
    });
    expect(
      (
        await post({
          custTin: '107397100',
          custName: 'X',
          lines,
          payments: [{ methodCd: '01', amount: '1000' }],
        }).expect(400)
      ).body.error.code,
    ).toBe('PURCHASE_CODE_REQUIRED');
  });

  it('refuses sales while the VSDC is BLOCKED and without sales.create', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
    const stale = await createCompanyWithDevice(vsdc.url, 'BLOCKED VSDC LTD');
    await prisma.device.update({
      where: { id: stale.device.id },
      data: { lastHealthOkAt: new Date(Date.now() - 10 * 60 * 1000) },
    });
    const blocked = await post(
      { lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '1000' }] },
      stale.admin.auth,
    ).expect(423);
    expect(blocked.body.error.code).toBe('VSDC_BLOCKED');
    const keeper = await createTestUser({
      companyId: setup.company.id,
      roleId: setup.roles.StockKeeper,
      branchIds: [setup.hq.id],
    });
    await post(
      { lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '1000' }] },
      keeper.auth,
    ).expect(403);
  });
});

describe('POST /sales/quote and invoice reads', () => {
  it('quotes without saving and lists / reads invoices of the company only', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '5340' });
    const before = await prisma.salesInvoice.count();
    const quoted = await request(app)
      .post('/api/v1/sales/quote')
      .set(setup.admin.auth)
      .send({
        lines: [{ itemId: item.id, qty: 1 }],
        payments: [{ methodCd: '01', amount: '6000' }],
      })
      .expect(200);
    expect(quoted.body).toMatchObject({
      totals: { totAmt: '5340.00', taxAmtB: '814.58' },
      change: '660.00',
      due: '0.00',
    });
    expect(await prisma.salesInvoice.count()).toBe(before);

    const list = await request(app)
      .get('/api/v1/sales/invoices?status=APPROVED')
      .set(setup.admin.auth)
      .expect(200);
    expect(list.body.total).toBeGreaterThan(0);
    expect(list.body.data.every((row: { status: string }) => row.status === 'APPROVED')).toBe(true);
    const other = await createCompanyWithDevice(vsdc.url, 'OTHER SALES LTD');
    expect(
      (await request(app).get('/api/v1/sales/invoices').set(other.admin.auth).expect(200)).body
        .total,
    ).toBe(0);
    await request(app)
      .get(`/api/v1/sales/invoices/${list.body.data[0].id}`)
      .set(other.admin.auth)
      .expect(404);
  });
});
