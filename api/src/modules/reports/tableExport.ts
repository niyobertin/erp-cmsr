/** CSV, Excel (SpreadsheetML, opens natively in Excel) and PDF renderers for ReportTableDto (CMSR-78). */
import PDFDocument from 'pdfkit';
import type { ReportTableDto } from '@cmsr/shared';

/** What the renderers need of a table: detailed reports and the ageing reports both fit. */
export type ExportTable = Pick<ReportTableDto, 'title' | 'columns' | 'rows' | 'totals'> & { kind?: string; from?: string | null; to?: string | null; truncated?: boolean };

const BOM = String.fromCharCode(0xfeff);
const cell = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(value));
const csvCell = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const isNumber = (value: string) => /^-?\d+(\.\d+)?$/.test(value);
const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lines(table: ExportTable): string[][] {
  const out = [table.columns.map((c) => c.label)];
  for (const row of table.rows) out.push(table.columns.map((c) => cell(row[c.key])));
  if (table.totals) out.push(table.columns.map((c, i) => (i === 0 ? 'Total' : cell(table.totals![c.key]))));
  return out;
}

/** UTF-8 with a BOM so Excel reads accents; \r\n line ends. */
export function toCsvFile(table: ExportTable): Buffer {
  return Buffer.from(`${BOM}${lines(table).map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8');
}

export function toExcelFile(table: ExportTable): Buffer {
  const rows = lines(table)
    .map((row, index) => {
      const cells = row
        .map((value) => (index > 0 && isNumber(value) ? `<Cell><Data ss:Type="Number">${value}</Data></Cell>` : `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`))
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${escapeXml(table.title.slice(0, 31))}"><Table>${rows}</Table></Worksheet></Workbook>`;
  return Buffer.from(xml, 'utf8');
}

export function toPdfFile(table: ExportTable, company: { tradeName: string; tin: string | null }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, info: { Title: table.title } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const left = 30;
    const width = doc.page.width - 60;
    doc.font('Helvetica-Bold').fontSize(14).text(table.title, left, 30);
    doc.font('Helvetica').fontSize(9).fillColor('#444444').text(`${company.tradeName} · TIN ${company.tin ?? '—'}${table.from ? ` · ${table.from} to ${table.to ?? ''}` : ''}`).fillColor('#000000');
    const data = lines(table);
    const weights = table.columns.map((column, i) => Math.max(6, ...data.map((row) => (row[i] ?? '').length), column.label.length) ** 0.8);
    const sum = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / sum) * width);
    const xs = widths.map((_, i) => left + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const bottom = doc.page.height - 40;
    let y = 70;
    const drawRow = (row: string[], bold: boolean) => {
      if (y > bottom) {
        doc.addPage();
        y = 30;
      }
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
      row.forEach((value, i) => doc.text(value, xs[i]! + 2, y, { width: widths[i]! - 4, align: table.columns[i]!.align, lineBreak: false, ellipsis: true }));
      y += 13;
    };
    drawRow(data[0]!, true);
    doc.moveTo(left, y - 2).lineTo(left + width, y - 2).lineWidth(0.5).stroke();
    data.slice(1).forEach((row, index, all) => drawRow(row, table.totals !== null && index === all.length - 1));
    doc.end();
  });
}
