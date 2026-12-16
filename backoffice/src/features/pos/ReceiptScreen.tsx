import { Check, ChevronDown, Download, Plus, Printer, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { ApiClientError, Decimal, PERMISSIONS, type CreatedSaleDto } from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { deliverReceipt } from '../sales/delivery.js';
import { isAlreadyPrinted, printInvoiceInFormat } from '../../lib/printing.js';
import { en } from '../../i18n/en.js';
import { createInvoiceCopy } from '../sales/api.js';
import { formatAmount } from './format.js';
import type { PaymentRow } from './PaymentScreen.js';

const t = en.sales;

const errorMessage = (caught: unknown) =>
  caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;

/**
 * "Payment successful!" after a signed sale (layout of the supplied mockup, our colours): a centred card
 * with the details of the sale, the change to give back, Print receipt (direct print), Download invoice
 * (PDF from the API) and New sale (Enter). The receipt itself, exactly as journaled, opens on demand.
 */
export function ReceiptScreen({
  sale,
  payments,
  methods,
  cashier,
  onNewSale,
  trainingMode = false,
}: {
  sale: CreatedSaleDto;
  payments: PaymentRow[];
  methods: { cd: string; name: string }[];
  cashier?: string | null;
  onNewSale: () => void;
  trainingMode?: boolean;
}) {
  const [showReceipt, setShowReceipt] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copyReceipt, setCopyReceipt] = useState<{
    label: string;
    invcNo: number;
    text: string;
  } | null>(null);
  /** Paper of the printable invoice: A4 sheet or 80 mm narrow roll (the templates in the API). */
  const [format, setFormat] = useState<'A4' | 'MM80'>('MM80');
  const downloadPdf = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const done = await deliverReceipt(sale.invoice, 'download', format);
      if (done.copy) setPrintMessage(en.sales.handedOver(done.label, done.invcNo, true));
    } catch (caught) {
      setDownloadError(
        caught instanceof Error ? caught.message : 'The invoice PDF could not be downloaded',
      );
    } finally {
      setDownloading(false);
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === 'Escape') onNewSale();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNewSale]);

  /**
   * First print of the original (CMSR-61). An 80 mm receipt goes to the branch printer as ESC/POS
   * bytes (the journaled text); without a configured printer the 80 mm template opens in the browser.
   * The A4 sheet is printed through the browser's print dialog. The API marks the first print; an
   * original prints once and reprints are CS/CR copies (step 37).
   */
  const print = async () => {
    setPrinting(true);
    setPrintError(null);
    setPrintMessage(null);
    try {
      const result = await printInvoiceInFormat(sale.invoice.id, format);
      setPrintMessage(
        result.transport === 'NETWORK' ? t.printedOn(result.printer) : t.printBrowserHint,
      );
    } catch (caught) {
      setPrintError(isAlreadyPrinted(caught) ? t.printedHint : t.printError(errorMessage(caught)));
    } finally {
      setPrinting(false);
    }
  };

  const printCopy = async () => {
    setCopying(true);
    setCopyError(null);
    setPrintError(null);
    setPrintMessage(null);
    try {
      const copy = await createInvoiceCopy(sale.invoice.id, crypto.randomUUID());
      setCopyReceipt({
        label: copy.invoice.label,
        invcNo: copy.invoice.invcNo,
        text: copy.receiptText,
      });
      const result = await printInvoiceInFormat(copy.invoice.id, format);
      setPrintMessage(
        result.transport === 'NETWORK'
          ? `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printedOn(result.printer)}`
          : `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printBrowserHint}`,
      );
    } catch (caught) {
      setCopyError(t.printError(errorMessage(caught)));
    } finally {
      setCopying(false);
    }
  };

  const used = payments.filter((row) => Number(row.amount) > 0);
  const methodName = (cd: string) => methods.find((method) => method.cd === cd)?.name ?? cd;
  const methodText = used.map((row) => methodName(row.methodCd)).join(' + ') || 'Cash';
  const tendered = used.reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
  const cashTendered = used
    .filter((row) => row.methodCd === '01')
    .reduce((sum, row) => sum.plus(row.amount), new Decimal(0));
  const signature = sale.invoice.signature;
  const label = sale.invoice.label;
  const receiptNo = signature
    ? `${signature.rcptNo}/${signature.totRcptNo} ${label}`
    : `${label} ${sale.invoice.invcNo}`;
  const change = new Decimal(sale.change || '0');
  const when = sale.invoice.confirmedAt
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Kigali',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(sale.invoice.confirmedAt))
    : null;

  const rows: [string, string, string?][] = [
    ['Total paid', `RWF ${formatAmount(sale.invoice.totals.totAmt)}`],
    ['Payment method', methodText],
    [
      cashTendered.greaterThan(0) ? 'Cash tendered' : 'Amount tendered',
      `RWF ${formatAmount(cashTendered.greaterThan(0) ? cashTendered : tendered)}`,
    ],
    ['Receipt number', receiptNo, 'mono'],
    ['Invoice', `${label} ${sale.invoice.invcNo}`, 'mono'],
    ...(when || cashier
      ? ([[cashier ? 'Date · cashier' : 'Date', [when, cashier].filter(Boolean).join(' · ')]] as [
          string,
          string,
        ][])
      : []),
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sale confirmed"
        className="grid max-h-[calc(100vh-24px)] w-full max-w-md gap-3 overflow-y-auto rounded-3xl bg-white px-6 py-5 text-center shadow-pop"
      >
        <span
          className="mx-auto flex h-11 w-14 items-center justify-center rounded-full bg-emerald-100 ring-4 ring-emerald-50"
          aria-hidden
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check className="h-5 w-5" strokeWidth={3} />
          </span>
        </span>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            {trainingMode ? 'Training sale signed' : 'Payment successful!'}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            {trainingMode
              ? 'The VSDC signed this training receipt. It is not an official receipt.'
              : 'The VSDC signed the sale. Give the customer their change and receipt.'}
          </p>
        </div>

        <div className="rounded-2xl bg-brand-600 px-5 py-3 text-white">
          <p className="text-xs font-semibold text-white/85">Change due</p>
          <p className="font-mono text-2xl font-bold tracking-tight" data-testid="receipt-change">
            RWF {formatAmount(change)}
          </p>
        </div>

        <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left text-xs">
          {rows.map(([label, value, style]) => (
            <div key={label} className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-slate-500">{label}</dt>
              <dd
                className={clsx(
                  'text-right font-semibold text-slate-900',
                  style === 'mono' &&
                    'rounded-md bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200',
                )}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        {signature?.sdcId && (
          <p className="flex items-center justify-center gap-1.5 rounded-control bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800">
            <ShieldCheck className="h-4 w-4" aria-hidden /> Signed by the VSDC · SDC ID{' '}
            {signature.sdcId}
          </p>
        )}

        <button
          type="button"
          onClick={() => setShowReceipt((open) => !open)}
          aria-expanded={showReceipt}
          className="-my-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-600"
        >
          {showReceipt ? 'Hide receipt' : 'View receipt'}{' '}
          <ChevronDown
            className={clsx('h-4 w-4 transition', showReceipt && 'rotate-180')}
            aria-hidden
          />
        </button>
        {showReceipt && (
          <div className="flex max-h-[300px] justify-center overflow-y-auto rounded-control bg-slate-100 p-3">
            <ReceiptPreview
              text={sale.receiptText}
              width={sale.receiptText.split('\n').some((line) => line.length > 40) ? 48 : 40}
            />
          </div>
        )}
        {!trainingMode && copyReceipt && (
          <section aria-label={t.copyPreview} className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              {t.copyPreview}: {copyReceipt.label} {copyReceipt.invcNo}
            </p>
            <div className="flex max-h-[300px] justify-center overflow-y-auto rounded-control bg-slate-100 p-3">
              <ReceiptPreview
                text={copyReceipt.text}
                width={copyReceipt.text.split('\n').some((line) => line.length > 40) ? 48 : 40}
              />
            </div>
          </section>
        )}

        <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-slate-600">
          <span>Paper</span>
          <div
            role="group"
            aria-label="Invoice paper"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            {(['MM80', 'A4'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={format === option}
                onClick={() => setFormat(option)}
                className={clsx(
                  'rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
                  format === option
                    ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200'
                    : 'text-slate-500 hover:text-slate-700',
                )}
              >
                {option === 'A4' ? 'A4' : '80 mm'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control border-2 border-brand-600 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
            disabled={printing}
            onClick={() => void print()}
          >
            <Printer className="h-5 w-5" aria-hidden /> {printing ? t.printing : 'Print receipt'}
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control border-2 border-brand-600 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
            disabled={downloading}
            onClick={() => void downloadPdf()}
          >
            <Download className="h-5 w-5" aria-hidden />{' '}
            {downloading ? 'Downloading…' : 'Download invoice'}
            <span className="rounded bg-brand-100 px-1 py-px text-[10px] font-bold text-brand-700">
              PDF
            </span>
          </button>
        </div>
        {!trainingMode && <Can permission={PERMISSIONS.SALES_COPY}>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-control border border-orange-400 bg-orange-50 text-sm font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60"
            disabled={copying}
            onClick={() => void printCopy()}
          >
            <Printer className="h-4 w-4" aria-hidden />
            {copying ? t.creatingCopy : 'Reprint last receipt'}
          </button>
        </Can>}
        {printMessage && (
          <p role="status" className="-mt-1 text-xs font-medium text-emerald-800">
            {printMessage}
          </p>
        )}
        {printError && (
          <p role="alert" className="-mt-1 text-xs font-medium text-rose-700">
            {printError}
          </p>
        )}
        {copyError && (
          <p role="alert" className="-mt-1 text-xs text-rose-700">
            {copyError}
          </p>
        )}
        {downloadError && (
          <p role="alert" className="-mt-1 text-xs font-medium text-rose-700">
            {downloadError}
          </p>
        )}
        <button
          type="button"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-brand-600 text-base font-bold text-white hover:from-brand-500 hover:to-brand-600"
          onClick={onNewSale}
          autoFocus
        >
          <Plus className="h-5 w-5" aria-hidden /> New sale
          <kbd className="ml-1 rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold">
            Enter
          </kbd>
        </button>
      </div>
    </div>
  );
}
