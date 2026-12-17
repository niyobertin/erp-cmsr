/**
 * The RRA report templates as web pages: the same words, figures, order and colours as the PDF that prints
 * (rraPdf.ts), laid out to be read on screen.
 */
import { kigaliStamp, xzHeader, xzRows, type ReportSheetDto, type XZReportData } from '@cmsr/shared';
import clsx from 'clsx';
import type { ReactNode } from 'react';

function Sheet({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <article aria-label={label} className={clsx('report-paper mx-auto overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm', className)}>
      {children}
    </article>
  );
}

/** The X or Z report: brown band, who and when, then the orange table. */
export function XzPaper({ data }: { data: XZReportData }) {
  const title = `${data.reportType} Report`;
  return (
    <Sheet label={title} className="max-w-3xl bg-[#F7F7F7] [--paper-grid:#DDDDDD] [--paper-head:#EB6B2A]">
      <header className="bg-[#904A2A] px-6 py-6 text-center">
        <h3 className="text-2xl font-bold text-white">{title}</h3>
      </header>
      <div className="px-4 py-6 sm:px-8">
        <dl className="space-y-1 text-sm">
          {xzHeader(data).map(([term, value]) => (
            <div key={term} className="flex flex-wrap gap-x-1.5">
              <dt className="font-bold">{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <h4 className="my-5 text-center text-base font-bold text-[#904A2A]">All Transactions</h4>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse bg-white text-sm">
            <thead>
              <tr className="text-left text-white">
                <th scope="col" className="font-bold">Description</th>
                <th scope="col" className="w-[45%] font-bold">Amount (RWF)</th>
              </tr>
            </thead>
            <tbody>
              {xzRows(data).map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="text-left">{row.label}</th>
                  <td className="tabular-nums">
                    {row.value}
                    {row.nested && (
                      <table className="w-full border border-dashed border-slate-300 text-center text-xs">
                        <thead>
                          <tr>
                            {row.nested.head.map((head) => (
                              <th key={head} scope="col" className="text-center font-bold">{head}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {row.nested.rows.map((cells) => (
                            <tr key={cells[0]}>
                              {cells.map((cell, index) => (
                                <td key={index} className="whitespace-nowrap">{cell}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <footer className="bg-[#904A2A] px-6 py-4 text-center text-white">
        <p className="text-sm">
          © {new Date(data.generatedAt).getUTCFullYear()} {data.tradeName}. All Rights Reserved.
        </p>
        <p className="mt-1 text-xs opacity-90">Generated on: {kigaliStamp(new Date(data.generatedAt))}</p>
      </footer>
    </Sheet>
  );
}

/** The sales, purchases, PLU and imports reports: title, company, then the bordered table and its total. */
export function ListPaper({ sheet }: { sheet: ReportSheetDto }) {
  const { totals } = sheet;
  const cell = 'text-center align-middle whitespace-pre-line';
  return (
    <Sheet label={sheet.title} className="px-4 py-6 sm:px-8 [--paper-grid:#000000] [--paper-head:#8B6959]">
      <h3 className="text-center text-lg font-bold">{sheet.title}</h3>
      <div className="mt-4 space-y-1 text-sm font-bold">
        <p>{sheet.tradeName}</p>
        <p>TIN: {sheet.tin}</p>
        <p>Date: {sheet.dateRange}</p>
        {sheet.lastRequest && <p>{sheet.lastRequest}</p>}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="text-white">
              {sheet.columns.map((column) => (
                <th key={column.label} scope="col" className={clsx(cell, 'font-bold')}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, index) => (
              <tr key={index}>
                {row.map((text, column) => (
                  <td key={column} className={cell}>{text}</td>
                ))}
              </tr>
            ))}
            {totals && (
              <tr className="paper-total font-bold">
                <td className={cell} colSpan={totals.labelSpan}>{totals.label}</td>
                {totals.cells.map((text, index) => (
                  <td key={index} className={cell}>{text}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-8 space-y-1 text-center text-xs">
        <p>Generated on: {kigaliStamp(new Date(sheet.generatedAt))}</p>
        {sheet.footerLines?.map((line) => <p key={line}>{line}</p>)}
      </div>
    </Sheet>
  );
}
