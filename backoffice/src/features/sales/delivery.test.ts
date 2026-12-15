import { beforeEach, describe, expect, it, vi } from 'vitest';

const download = vi.fn(async () => undefined);
const print = vi.fn(async () => ({ transport: 'BROWSER' as const }));
const markPrinted = vi.fn(async () => ({}));
const makeCopy = vi.fn(async () => ({ invoice: { id: 'copy-1', label: 'CS', invcNo: 99 } }));
vi.mock('../../lib/download.js', () => ({ downloadInvoicePdf: (...args: unknown[]) => download(...(args as [])) }));
vi.mock('../../lib/printing.js', () => ({
  printInvoiceInFormat: (...args: unknown[]) => print(...(args as [])),
  printInvoiceReceipt: (...args: unknown[]) => markPrinted(...(args as [])),
  isAlreadyPrinted: (caught: unknown) => (caught as { code?: string })?.code === 'ALREADY_PRINTED',
}));
vi.mock('./api.js', () => ({ createInvoiceCopy: (...args: unknown[]) => makeCopy(...(args as [])) }));

const { deliverReceipt, canCopy } = await import('./delivery.js');
const ns = { id: 'ns-1', label: 'NS', invcNo: 4, status: 'APPROVED', salesType: 'NORMAL', printedAt: null } as const;

describe('deliverReceipt: the original once, then copies', () => {
  beforeEach(() => vi.clearAllMocks());

  it('first download hands over the original and records it as printed', async () => {
    expect(await deliverReceipt(ns, 'download', 'A4')).toEqual({ copy: false, label: 'NS', invcNo: 4 });
    expect(markPrinted).toHaveBeenCalledWith('ns-1', { transport: 'BROWSER', format: 'A4' });
    expect(download).toHaveBeenCalledWith(ns, 'A4');
    expect(makeCopy).not.toHaveBeenCalled();
  });

  it('a second download or print issues a COPY and uses it', async () => {
    const handed = { ...ns, printedAt: '2026-12-15T00:00:00Z' };
    expect(await deliverReceipt(handed, 'download', 'MM80')).toEqual({ copy: true, label: 'CS', invcNo: 99 });
    expect(download).toHaveBeenCalledWith({ id: 'copy-1', label: 'CS', invcNo: 99 }, 'MM80');
    expect(await deliverReceipt(handed, 'print', 'A4')).toMatchObject({ copy: true });
    expect(print).toHaveBeenCalledWith('copy-1', 'A4');
    expect(markPrinted).not.toHaveBeenCalled();
  });

  it('turns into a copy when someone else handed the original over a moment ago', async () => {
    print.mockRejectedValueOnce({ code: 'ALREADY_PRINTED' });
    expect(await deliverReceipt(ns, 'print', 'A4')).toMatchObject({ copy: true, label: 'CS' });
  });

  it('training and proforma documents have no copies', async () => {
    const ts = { ...ns, label: 'TS', salesType: 'TRAINING', printedAt: '2026-12-15T00:00:00Z' } as const;
    expect(canCopy(ts)).toBe(false);
    expect(await deliverReceipt(ts, 'download', 'A4')).toMatchObject({ copy: false, label: 'TS' });
    expect(makeCopy).not.toHaveBeenCalled();
  });
});
