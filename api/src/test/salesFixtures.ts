/**
 * Test fixtures for the sale flow (CMSR-45 / 39 / 50): RRA code lists, items created straight in the
 * DB (no VSDC round trip) and stock put on hand through the stock ledger (the only stock writer).
 */
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { CODE_CLASSES, type ProductType } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import * as ledger from '../modules/stock/stockLedger.service.js';
import { ensureDefaultWarehouse } from '../modules/stock/warehouses.default.js';

export const ITEM_CLASS = '5059690800';

/** Code lists the sale flow validates against (tax types, stock in/out types, payment methods…). */
export async function seedSaleCodeLists(): Promise<void> {
  const classes: [string, string][] = [
    [CODE_CLASSES.TAX_TYPE, 'Tax Type'],
    [CODE_CLASSES.COUNTRY, 'Country'],
    [CODE_CLASSES.QUANTITY_UNIT, 'Quantity Unit'],
    [CODE_CLASSES.PACKAGING_UNIT, 'Packing Unit'],
    [CODE_CLASSES.STOCK_IO_TYPE, 'Stock I/O Type'],
    [CODE_CLASSES.PAYMENT_METHOD, 'Payment Type'],
    [CODE_CLASSES.REFUND_REASON, 'Refund Reason'],
  ];
  for (const [cls, name] of classes) await prisma.codeClass.upsert({ where: { cls }, create: { cls, name }, update: {} });
  const codes: [string, string, string][] = [
    [CODE_CLASSES.TAX_TYPE, 'A', 'A-EX'],
    [CODE_CLASSES.TAX_TYPE, 'B', 'B-18.00%'],
    [CODE_CLASSES.TAX_TYPE, 'C', 'C'],
    [CODE_CLASSES.TAX_TYPE, 'D', 'D'],
    [CODE_CLASSES.COUNTRY, 'RW', 'Rwanda'],
    [CODE_CLASSES.QUANTITY_UNIT, 'U', 'Pieces'],
    [CODE_CLASSES.PACKAGING_UNIT, 'NT', 'Net'],
    [CODE_CLASSES.PAYMENT_METHOD, '01', 'CASH'],
    [CODE_CLASSES.PAYMENT_METHOD, '02', 'CREDIT'],
    [CODE_CLASSES.PAYMENT_METHOD, '03', 'CASH/CREDIT'],
    [CODE_CLASSES.PAYMENT_METHOD, '04', 'BANK CHECK'],
    [CODE_CLASSES.PAYMENT_METHOD, '05', 'DEBIT&CREDIT CARD'],
    [CODE_CLASSES.PAYMENT_METHOD, '06', 'MOBILE MONEY'],
    [CODE_CLASSES.PAYMENT_METHOD, '07', 'OTHER'],
    [CODE_CLASSES.REFUND_REASON, '01', 'Return'],
    ...['01', '02', '03', '04', '05', '06', '11', '12', '13', '14', '15', '16'].map((cd) => [CODE_CLASSES.STOCK_IO_TYPE, cd, cd] as [string, string, string]),
  ];
  for (const [cls, cd, name] of codes) {
    await prisma.code.upsert({ where: { cls_cd: { cls, cd } }, create: { cls, cd, name, active: true }, update: { active: true, name } });
  }
  await prisma.itemClass.upsert({ where: { code: ITEM_CLASS }, create: { code: ITEM_CLASS, name: 'Class', level: 4, taxTyCd: 'B' }, update: { active: true } });
}

let sequence = 0;

/** An item of the company, straight in the DB (unique itemCd per call). */
export async function createSaleItem(
  companyId: string,
  overrides: Partial<Prisma.ItemUncheckedCreateInput> & { itemTyCd?: ProductType } = {},
) {
  sequence += 1;
  const digit = overrides.itemTyCd === 'SERVICE' ? '3' : overrides.itemTyCd === 'RAW_MATERIAL' ? '1' : '2';
  return prisma.item.create({
    data: {
      companyId,
      itemCd: `RW${digit}NTU${String(Date.now() % 1e5).padStart(5, '0')}${String(sequence).padStart(2, '0')}`.slice(0, 20),
      itemClsCd: ITEM_CLASS,
      itemTyCd: 'FINISHED_PRODUCT',
      name: `Item ${randomUUID().slice(0, 6)}`,
      originCountry: 'RW',
      pkgUnitCd: 'NT',
      qtyUnitCd: 'U',
      taxTyCd: 'B',
      defaultPrice: '1000',
      ...overrides,
    },
  });
}

/** Puts `qty` of each item on hand in the branch's default warehouse (incoming adjustment 06). */
export async function stockIn(
  setup: { hq: { id: string; companyId: string }; device: { id: string }; admin: { user: { id: string } } },
  lines: { itemId: string; qty: string | number }[],
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const warehouse = await ensureDefaultWarehouse(tx, setup.hq);
    await ledger.post(tx, {
      branchId: setup.hq.id,
      deviceId: setup.device.id,
      warehouseId: warehouse.id,
      sarTyCd: '06',
      registrationType: 'M',
      occurredAt: new Date(),
      sourceType: 'ADJUSTMENT',
      userId: setup.admin.user.id,
      lines: lines.map((line) => ({ itemId: line.itemId, qty: String(line.qty), unitPrice: '0' })),
    });
    return warehouse.id;
  });
}

/** A bare NS invoice row (PENDING_SIGNATURE) for tests that need an invoice id (signatures, journal). */
export async function createDraftInvoice(input: { companyId: string; branchId: string; deviceId: string; userId: string }) {
  const warehouse = await prisma.$transaction((tx) => ensureDefaultWarehouse(tx, { id: input.branchId, companyId: input.companyId }));
  const last = await prisma.salesInvoice.aggregate({ where: { branchId: input.branchId }, _max: { invcNo: true } });
  const zero = '0';
  return prisma.salesInvoice.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId,
      deviceId: input.deviceId,
      warehouseId: warehouse.id,
      invcNo: (last._max.invcNo ?? 0) + 1,
      salesType: 'NORMAL',
      receiptType: 'SALE',
      status: 'PENDING_SIGNATURE',
      salesDate: new Date(),
      totItemCnt: 1,
      taxblAmtA: zero, taxblAmtB: '1180', taxblAmtC: zero, taxblAmtD: zero,
      taxRtA: zero, taxRtB: '18', taxRtC: zero, taxRtD: zero,
      taxAmtA: zero, taxAmtB: '180', taxAmtC: zero, taxAmtD: zero,
      totTaxblAmt: '1180', totTaxAmt: '180', totAmt: '1180',
      issuedById: input.userId,
    },
  });
}
