import PDFDocument from 'pdfkit';
import type { PartyPaymentDto } from '@cmsr/shared';

const money = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * "PAYMENT RECEIPT" for money received from a customer (CMSR-70). It is a NON-FISCAL document: it has no
 * VSDC signature or fiscal counter and says so on the page, so it can never be mistaken for a tax receipt.
 */
export function renderPaymentReceiptPdf(
  payment: PartyPaymentDto,
  company: { tradeName: string; tin: string; address: string },
  methodName: string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36, info: { Title: `Payment receipt ${payment.paymentNo}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const width = doc.page.width - 72;

    doc.font('Helvetica-Bold').fontSize(14).text(company.tradeName, { width });
    doc.font('Helvetica').fontSize(8.5).fillColor('#444444').text(`TIN ${company.tin}${company.address ? ` · ${company.address}` : ''}`, { width });
    doc.fillColor('#000000').moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(16).text('PAYMENT RECEIPT', { width });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#b91c1c').text('THIS IS NOT A TAX RECEIPT / NOT AN OFFICIAL RECEIPT', { width });
    doc.fillColor('#000000').moveDown(0.6);

    const row = (label: string, value: string) => {
      doc.font('Helvetica').fontSize(9).text(label, { continued: true, width }).font('Helvetica-Bold').text(`  ${value}`);
    };
    row('Receipt no:', String(payment.paymentNo));
    row('Date:', payment.paidAt.slice(0, 10));
    row('Received from:', payment.partyName);
    row('Method:', methodName + (payment.bankAccountName ? ` · ${payment.bankAccountName}` : ''));
    if (payment.reference) row('Reference:', payment.reference);
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(13).text(`Amount received: ${money(payment.amount)} RWF`, { width });
    doc.moveDown(0.6);

    doc.font('Helvetica-Bold').fontSize(9).text('Applied to', { width });
    doc.font('Helvetica').fontSize(9);
    if (payment.allocations.length === 0) doc.text('No document (kept as customer credit)', { width });
    for (const allocation of payment.allocations) doc.text(`${allocation.reference}   ${money(allocation.amount)}`, { width });
    if (Number(payment.unallocated) > 0) doc.text(`Kept as customer credit   ${money(payment.unallocated)}`, { width });
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(7.5).fillColor('#666666').text(`Recorded by ${payment.createdBy}. Tax invoices are the signed NS receipts of the sales.`, { width });
    doc.end();
  });
}
