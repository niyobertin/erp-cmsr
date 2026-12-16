import type { SalesInvoiceDto } from '@cmsr/shared';
import { downloadInvoicePdf } from '../../lib/download.js';
import { isAlreadyPrinted, printInvoiceInFormat } from '../../lib/printing.js';
import { createInvoiceCopy } from './api.js';

type Paper = 'A4' | 'MM80';
type Receipt = Pick<SalesInvoiceDto, 'id' | 'label' | 'invcNo' | 'status' | 'salesType' | 'printedAt'>;

/** Only signed normal receipts (NS, NR) have copies; training and proforma documents are handed out as they are. */
export const canCopy = (row: Receipt) =>
  row.status === 'APPROVED' && row.salesType === 'NORMAL' && (row.label === 'NS' || row.label === 'NR');

export type Delivered = { copy: boolean; label: string; invcNo: number };

/**
 * Hands the receipt over. The ORIGINAL is handed over once, by print or by download; every later print or download
 * is a COPY (CS/CR): a new signed copy document is issued and that is what is printed or downloaded.
 * The API enforces this (it refuses a second hand-over with ALREADY_PRINTED).
 */
export async function deliverReceipt(row: Receipt, how: 'download' | 'print', paper: Paper): Promise<Delivered> {
  if (!canCopy(row)) {
    if (how === 'download') await downloadInvoicePdf(row, paper);
    else await printInvoiceInFormat(row.id, paper);
    return { copy: false, label: row.label, invcNo: row.invcNo };
  }
  if (!row.printedAt) {
    try {
      // Either one hands the original over; the API records it.
      if (how === 'print') await printInvoiceInFormat(row.id, paper);
      else await downloadInvoicePdf(row, paper);
      return { copy: false, label: row.label, invcNo: row.invcNo };
    } catch (caught) {
      if (!isAlreadyPrinted(caught)) throw caught;
      // The original was already handed over: this one is a copy.
    }
  }
  const made = await createInvoiceCopy(row.id, crypto.randomUUID());
  const copy = made.invoice;
  if (how === 'download') await downloadInvoicePdf(copy, paper);
  else await printInvoiceInFormat(copy.id, paper);
  return { copy: true, label: copy.label, invcNo: copy.invcNo };
}
