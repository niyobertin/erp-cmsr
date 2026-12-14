import PDFDocument from 'pdfkit';
import type { StatementDto } from '@cmsr/shared';

const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const LEFT = 40;
const RIGHT = 555;
export type StatementPdfOptions = {
  title?: string;
  /** Second line under the party name; default: customer number, payment terms and credit limit. */
  partyLine?: string;
  increaseLabel?: string;
  reductionLabel?: string;
  closingLabel?: string;
  note?: string;
};

const COLUMNS = [
  { title: 'Date', x: 40, w: 62, align: 'left' as const },
  { title: 'Document', x: 104, w: 70, align: 'left' as const },
  { title: 'Description', x: 176, w: 150, align: 'left' as const },
  { title: 'Invoiced', x: 328, w: 76, align: 'right' as const },
  { title: 'Credit', x: 406, w: 70, align: 'right' as const },
  { title: 'Balance', x: 478, w: 77, align: 'right' as const },
];
const ROW = 16;
const BOTTOM = 790;

/**
 * The statement as an A4 PDF (CMSR-40): company, customer and period, an opening balance row, one row per
 * document with the running balance, totals and the closing balance. Long statements continue on new pages
 * with the table header repeated.
 */
export function renderStatementPdf(statement: StatementDto, options: StatementPdfOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Statement ${statement.customer.name}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(15).text(statement.company.tradeName, LEFT, 40);
    doc.font('Helvetica').fontSize(8.5).fillColor('#444444');
    doc.text(`TIN ${statement.company.tin}${statement.company.address ? ` · ${statement.company.address}` : ''}`);
    doc.fillColor('#000000');
    doc.font('Helvetica-Bold').fontSize(13).text(options.title ?? 'CUSTOMER STATEMENT', LEFT, 40, { width: RIGHT - LEFT, align: 'right' });
    doc.font('Helvetica').fontSize(9).text(`${statement.from} to ${statement.to}`, LEFT, 58, { width: RIGHT - LEFT, align: 'right' });

    doc.moveTo(LEFT, 84).lineTo(RIGHT, 84).lineWidth(0.6).stroke();
    doc.font('Helvetica-Bold').fontSize(10).text(statement.customer.name, LEFT, 92);
    doc.font('Helvetica').fontSize(8.5);
    doc.text(
      options.partyLine ??
        [
          `Customer no. ${statement.customer.custNo}`,
          statement.customer.tin ? `TIN ${statement.customer.tin}` : null,
          `Payment terms ${statement.customer.paymentTermDays} day${statement.customer.paymentTermDays === 1 ? '' : 's'}`,
          `Credit limit ${money(statement.customer.creditLimit)} RWF`,
        ]
          .filter(Boolean)
          .join(' · '),
    );

    let y = 128;
    const columnTitles = COLUMNS.map((column, index) => (index === 3 ? (options.increaseLabel ?? column.title) : index === 4 ? (options.reductionLabel ?? column.title) : column.title));
    const header = () => {
      doc.rect(LEFT, y, RIGHT - LEFT, ROW).fill('#eef1f6').fillColor('#000000');
      doc.font('Helvetica-Bold').fontSize(8);
      COLUMNS.forEach((column, index) => doc.text(columnTitles[index]!, column.x + 2, y + 4, { width: column.w - 4, align: column.align, lineBreak: false }));
      y += ROW;
    };
    const row = (cells: string[], bold = false) => {
      if (y + ROW > BOTTOM) {
        doc.addPage();
        y = 40;
        header();
      }
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      COLUMNS.forEach((column, index) =>
        doc.text(cells[index] ?? '', column.x + 2, y + 4, { width: column.w - 4, align: column.align, lineBreak: false, ellipsis: true }),
      );
      doc.moveTo(LEFT, y + ROW).lineTo(RIGHT, y + ROW).lineWidth(0.25).strokeColor('#cccccc').stroke().strokeColor('#000000');
      y += ROW;
    };

    header();
    row(['', '', 'Opening balance', '', '', money(statement.openingBalance)], true);
    if (statement.lines.length === 0) row(['', '', 'No credit documents in this period', '', '', '']);
    for (const line of statement.lines) {
      row([
        line.date,
        line.reference,
        line.description,
        Number(line.debit) > 0 ? money(line.debit) : '',
        Number(line.credit) > 0 ? money(line.credit) : '',
        money(line.balance),
      ]);
    }
    row(['', '', 'Totals', money(statement.totalDebit), money(statement.totalCredit), ''], true);
    row(['', '', options.closingLabel ?? 'Closing balance (RWF)', '', '', money(statement.closingBalance)], true);

    doc.font('Helvetica').fontSize(7.5).fillColor('#666666');
    doc.text(
      options.note ?? 'Invoiced = credit part of signed sales (NS). Credit = refunds (NR) and payments received. Training, proforma and copy documents are not included.',
      LEFT,
      Math.min(y + 12, BOTTOM + 10),
      { width: RIGHT - LEFT },
    );
    doc.end();
  });
}
