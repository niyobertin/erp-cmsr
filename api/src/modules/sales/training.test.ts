import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from './sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let totalReceipt = 0;

function signing() {
  return (_payload: Record<string, unknown>) => {
    totalReceipt += 1;
    return vsdcOk({
      rcptNo: 1,
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: totalReceipt,
      vsdcRcptPbctDate: '20261201020000',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

function postTraining(
  path: string,
  payload: Record<string, unknown>,
  key = randomUUID(),
) {
  return request(app)
    .post(`/api/v1/training/sales/invoices${path}`)
    .set(setup.admin.auth)
    .set('Idempotency-Key', key)
    .send(payload);
}

function expectedBody(input: {
  invcNo: number;
  orgInvcNo: number;
  item: { id: string; itemCd: string };
  itemName: string;
  rcptTyCd: 'S' | 'R';
  salesSttsCd: '02' | '05';
  rfdRsnCd: string | null;
}) {
  return {
    tin: setup.company.tin,
    bhfId: '00',
    invcNo: input.invcNo,
    orgInvcNo: input.orgInvcNo,
    custTin: null,
    prcOrdCd: null,
    custNm: null,
    salesTyCd: 'T',
    rcptTyCd: input.rcptTyCd,
    pmtTyCd: '01',
    salesSttsCd: input.salesSttsCd,
    cfmDt: expect.stringMatching(/^\d{14}$/),
    salesDt: expect.stringMatching(/^\d{8}$/),
    stockRlsDt: null,
    cnclReqDt: null,
    cnclDt: null,
    rfdDt: input.rcptTyCd === 'S' ? null : expect.stringMatching(/^\d{14}$/),
    rfdRsnCd: input.rfdRsnCd,
    totItemCnt: 1,
    taxblAmtA: 0,
    taxblAmtB: 1180,
    taxblAmtC: 0,
    taxblAmtD: 0,
    taxRtA: 0,
    taxRtB: 18,
    taxRtC: 0,
    taxRtD: 0,
    taxAmtA: 0,
    taxAmtB: 180,
    taxAmtC: 0,
    taxAmtD: 0,
    totTaxblAmt: 1180,
    totTaxAmt: 180,
    totAmt: 1180,
    prchrAcptcYn: 'N',
    remark: null,
    regrId: setup.admin.user.username,
    regrNm: setup.admin.user.fullName || setup.admin.user.username,
    modrId: setup.admin.user.username,
    modrNm: setup.admin.user.fullName || setup.admin.user.username,
    receipt: {
      custTin: null,
      custMblNo: null,
      rptNo: 1,
      trdeNm: 'TRAINING FLOW LTD',
      adrs: 'KN 1 St.',
      topMsg: null,
      btmMsg: null,
      prchrAcptcYn: 'N',
    },
    itemList: [
      {
        itemSeq: 1,
        itemCd: input.item.itemCd,
        itemClsCd: '5059690800',
        itemNm: input.itemName,
        bcd: null,
        pkgUnitCd: 'NT',
        pkg: 1,
        qtyUnitCd: 'U',
        qty: 1,
        prc: 1180,
        splyAmt: 1180,
        dcRt: 0,
        dcAmt: 0,
        isrccCd: null,
        isrccNm: null,
        isrcRt: null,
        isrcAmt: null,
        taxTyCd: 'B',
        taxblAmt: 1180,
        taxAmt: 180,
        totAmt: 1180,
      },
    ],
  };
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'TRAINING FLOW LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
});
beforeEach(() => {
  totalReceipt = 0;
  vsdc.reply(SAVE_SALES_PATH, signing());
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('training mode TS/TR', () => {
  it('creates a signed TS without stock effects and returns it in the separate list', async () => {
    const item = await createSaleItem(setup.company.id, {
      name: 'Training item',
      defaultPrice: '1180',
    });
    const result = await postTraining('', {
      lines: [{ itemId: item.id, qty: '1' }],
      payments: [{ methodCd: '01', amount: '1180' }],
    }).expect(201);
    const invoice = result.body.invoice;
    expect(vsdc.bodies(SAVE_SALES_PATH)[0]).toStrictEqual(
      expectedBody({
        invcNo: invoice.invcNo,
        orgInvcNo: 0,
        item,
        itemName: 'Training item',
        rcptTyCd: 'S',
        salesSttsCd: '02',
        rfdRsnCd: null,
      }),
    );
    expect(invoice).toMatchObject({ salesType: 'TRAINING', label: 'TS', status: 'APPROVED' });
    expect(result.body.receiptText).toContain('TRAINING MODE');
    expect(result.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    expect(result.body.receiptText).not.toContain('Signature:');
    expect(
      await prisma.stockMovement.count({ where: { sourceId: invoice.id } }),
    ).toBe(0);

    const list = await request(app)
      .get(`/api/v1/training/sales/invoices?label=TS&from=${invoice.salesDate}&to=${invoice.salesDate}`)
      .set(setup.admin.auth)
      .expect(200);
    expect(list.body).toMatchObject({
      total: 1,
      data: [{ id: invoice.id, label: 'TS', salesType: 'TRAINING' }],
    });
  });

  it('signs a TR against a TS and does not post stock or a normal refund log', async () => {
    const item = await createSaleItem(setup.company.id, {
      name: 'Training refund item',
      defaultPrice: '1180',
    });
    const sale = await postTraining('', {
      lines: [{ itemId: item.id, qty: '1' }],
      payments: [{ methodCd: '01', amount: '1180' }],
    }).expect(201);
    const original = sale.body.invoice;

    const refund = await postTraining(`/${original.id}/refund`, {
      lines: [{ lineId: item.id, qty: 1 }],
      refundReasonCd: '01',
      justification: 'Training exercise',
      recipientName: 'Practice customer',
      payments: [{ methodCd: '01', amount: 1180 }],
    }).expect(201);
    const sentRefund = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    expect(sentRefund).toStrictEqual(
      expectedBody({
        invcNo: refund.body.invoice.invcNo,
        orgInvcNo: original.invcNo,
        item,
        itemName: 'Training refund item',
        rcptTyCd: 'R',
        salesSttsCd: '05',
        rfdRsnCd: '01',
      }),
    );
    expect(refund.body.invoice).toMatchObject({
      salesType: 'TRAINING',
      label: 'TR',
      status: 'APPROVED',
    });
    const storedRefund = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: refund.body.invoice.id },
      select: { originalInvoiceId: true },
    });
    expect(storedRefund.originalInvoiceId).toBe(original.id);
    expect(refund.body.receiptText).toContain('TRAINING MODE');
    expect(refund.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    expect(refund.body.receiptText).not.toContain('Signature:');
    expect(
      await prisma.stockMovement.count({
        where: { sourceId: { in: [original.id, refund.body.invoice.id] } },
      }),
    ).toBe(0);
    expect(await prisma.refundLog.count({ where: { invoiceId: refund.body.invoice.id } })).toBe(0);
    const unchangedOriginalLine = await prisma.salesInvoiceLine.findFirstOrThrow({
      where: { invoiceId: original.id, itemId: item.id },
      select: { refundedQty: true },
    });
    expect(unchangedOriginalLine.refundedQty?.toString() ?? '0').toBe('0');

    const duplicateRefund = await postTraining(`/${original.id}/refund`, {
      lines: [{ lineId: item.id, qty: 1 }],
      refundReasonCd: '01',
      justification: 'Training exercise',
      recipientName: 'Practice customer',
      payments: [{ methodCd: '01', amount: 1180 }],
    }).expect(422);
    expect(duplicateRefund.body.error.code).toBe('REFUND_EXCEEDS_AVAILABLE');

    const trainingCount = await prisma.salesInvoice.count({
      where: { companyId: setup.company.id, salesType: 'TRAINING' },
    });
    const forgedNormalSale = await request(app)
      .post('/api/v1/sales/invoices')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ itemId: item.id, qty: '1' }],
        payments: [{ methodCd: '01', amount: '1180' }],
        salesType: 'TRAINING',
      })
      .expect(400);
    expect(forgedNormalSale.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      await prisma.salesInvoice.count({
        where: { companyId: setup.company.id, salesType: 'TRAINING' },
      }),
    ).toBe(trainingCount);
  });
});
