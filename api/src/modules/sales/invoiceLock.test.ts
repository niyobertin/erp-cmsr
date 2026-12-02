import type { Request, Response } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { listRoutes } from '../../lib/listRoutes.js';
import { prisma } from '../../lib/prisma.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { createCompanyWithDevice } from '../../test/fakeVsdc.js';
import { createDraftInvoice, createSaleItem } from '../../test/salesFixtures.js';
import { assertInvoiceStatusChange, canChangeInvoiceStatus } from './invoiceStatus.js';

const app = createApp();
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;

/** An APPROVED invoice with one line and one payment. */
async function approvedInvoice() {
  const draft = await createDraftInvoice({ companyId: setup.company.id, branchId: setup.hq.id, deviceId: setup.device.id, userId: setup.admin.user.id });
  const item = await createSaleItem(setup.company.id);
  await prisma.salesInvoiceLine.create({
    data: {
      invoiceId: draft.id, itemSeq: 1, itemId: item.id, itemCd: item.itemCd, itemClsCd: item.itemClsCd, itemName: item.name,
      pkgUnitCd: 'NT', pkg: '1', qtyUnitCd: 'U', qty: '1', unitPrice: '1180', supplyAmt: '1180', taxTyCd: 'B', taxableAmt: '1180', taxAmt: '180', totalAmt: '1180',
    },
  });
  await prisma.invoicePayment.create({ data: { invoiceId: draft.id, methodCd: '01', amount: '1180' } });
  return prisma.salesInvoice.update({ where: { id: draft.id }, data: { status: 'APPROVED', confirmedAt: new Date() } });
}

beforeAll(async () => {
  setup = await createCompanyWithDevice('http://127.0.0.1:1', 'LOCKED INVOICES LTD');
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('API layer (CMSR-56, T14)', () => {
  it('has no PUT / PATCH / DELETE route for invoices, lines, payments, signatures or the journal', async () => {
    const mutating = listRoutes(app).filter(
      (route) => ['put', 'patch', 'delete'].includes(route.method) && /^\/api\/v1\/(sales\/invoices|receipts|audit\/journal)/.test(route.path),
    );
    expect(mutating).toEqual([]);
    const invoice = await approvedInvoice();
    for (const method of ['put', 'patch', 'delete'] as const) {
      const response = await request(app)[method](`/api/v1/sales/invoices/${invoice.id}`).set(setup.admin.auth).send({ totAmt: '1' });
      expect([404, 405]).toContain(response.status);
    }
  });
});

describe('database layer', () => {
  const locked = /cannot be modified/;

  it('refuses any change of an approved invoice header, also a field the issue trigger alone would let through', async () => {
    const invoice = await approvedInvoice();
    await expect(prisma.$executeRaw`UPDATE "SalesInvoice" SET "totAmt" = 1 WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`UPDATE "SalesInvoice" SET "invcNo" = 99999 WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`UPDATE "SalesInvoice" SET "custName" = 'Someone else' WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`UPDATE "SalesInvoice" SET status = 'FAILED' WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`DELETE FROM "SalesInvoice" WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
  });

  it('allows APPROVED → REFUNDED with its refund date, and nothing after', async () => {
    const invoice = await approvedInvoice();
    await prisma.salesInvoice.update({ where: { id: invoice.id }, data: { status: 'REFUNDED', refundedAt: new Date(), refundReasonCd: '01' } });
    await expect(prisma.$executeRaw`UPDATE "SalesInvoice" SET status = 'APPROVED' WHERE id = ${invoice.id}::uuid`).rejects.toThrow(locked);
  });

  it('locks lines except refundedQty, and payments', async () => {
    const invoice = await approvedInvoice();
    await expect(prisma.$executeRaw`UPDATE "SalesInvoiceLine" SET qty = 5 WHERE "invoiceId" = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`DELETE FROM "SalesInvoiceLine" WHERE "invoiceId" = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await prisma.$executeRaw`UPDATE "SalesInvoiceLine" SET "refundedQty" = 1 WHERE "invoiceId" = ${invoice.id}::uuid`;
    await expect(prisma.$executeRaw`UPDATE "InvoicePayment" SET amount = 1 WHERE "invoiceId" = ${invoice.id}::uuid`).rejects.toThrow(locked);
    await expect(prisma.$executeRaw`DELETE FROM "InvoicePayment" WHERE "invoiceId" = ${invoice.id}::uuid`).rejects.toThrow(locked);
  });

  it('leaves invoices that are not signed yet changeable (the sale flow marks them FAILED)', async () => {
    const draft = await createDraftInvoice({ companyId: setup.company.id, branchId: setup.hq.id, deviceId: setup.device.id, userId: setup.admin.user.id });
    await prisma.salesInvoice.update({ where: { id: draft.id }, data: { status: 'FAILED', rraResultCd: '882' } });
  });
});

describe('status rule and error mapping', () => {
  it('only APPROVED → REFUNDED after approval', () => {
    expect(canChangeInvoiceStatus('PENDING_SIGNATURE', 'APPROVED')).toBe(true);
    expect(canChangeInvoiceStatus('APPROVED', 'REFUNDED')).toBe(true);
    expect(canChangeInvoiceStatus('APPROVED', 'FAILED')).toBe(false);
    expect(canChangeInvoiceStatus('REFUNDED', 'APPROVED')).toBe(false);
    expect(() => assertInvoiceStatusChange('APPROVED', 'CANCELLED')).toThrow(expect.objectContaining({ code: 'INVOICE_LOCKED', status: 409 }));
  });

  it('turns the database exceptions into 409 INVOICE_LOCKED / RECORD_LOCKED', () => {
    const send = (message: string) => {
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
      errorHandler(new Error(message), {} as Request, res as unknown as Response, () => {});
      return { status: res.status.mock.calls[0]![0] as number, code: (res.json.mock.calls[0]![0] as { error: { code: string } }).error.code };
    };
    expect(send('Approved invoice 123 cannot be modified')).toEqual({ status: 409, code: 'INVOICE_LOCKED' });
    expect(send('Line of approved invoice 123 cannot be modified')).toEqual({ status: 409, code: 'INVOICE_LOCKED' });
    expect(send('The electronic journal is append-only and cannot be modified (UPDATE)')).toEqual({ status: 409, code: 'RECORD_LOCKED' });
  });
});
