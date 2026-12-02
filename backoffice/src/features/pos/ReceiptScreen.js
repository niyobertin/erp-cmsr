import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Check, ChevronDown, Download, Plus, Printer, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { ApiClientError, Decimal, PERMISSIONS } from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { downloadInvoicePdf } from '../../lib/download.js';
import { isAlreadyPrinted, printInvoiceInFormat } from '../../lib/printing.js';
import { en } from '../../i18n/en.js';
import { createInvoiceCopy } from '../sales/api.js';
import { formatAmount } from './format.js';
const t = en.sales;
const errorMessage = (caught) => caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;
/**
 * "Payment successful!" after a signed sale (layout of the supplied mockup, our colours): a centred card
 * with the details of the sale, the change to give back, Print receipt (direct print), Download invoice
 * (PDF from the API) and New sale (Enter). The receipt itself, exactly as journaled, opens on demand.
 */
export function ReceiptScreen({ sale, payments, methods, cashier, onNewSale, trainingMode = false, }) {
    const [showReceipt, setShowReceipt] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState(null);
    const [printing, setPrinting] = useState(false);
    const [printMessage, setPrintMessage] = useState(null);
    const [printError, setPrintError] = useState(null);
    const [copying, setCopying] = useState(false);
    const [copyError, setCopyError] = useState(null);
    const [copyReceipt, setCopyReceipt] = useState(null);
    /** Paper of the printable invoice: A4 sheet or 80 mm narrow roll (the templates in the API). */
    const [format, setFormat] = useState('MM80');
    const downloadPdf = async () => {
        setDownloading(true);
        setDownloadError(null);
        try {
            await downloadInvoicePdf(sale.invoice, format);
        }
        catch (caught) {
            setDownloadError(caught instanceof Error ? caught.message : 'The invoice PDF could not be downloaded');
        }
        finally {
            setDownloading(false);
        }
    };
    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Enter' || event.key === 'Escape')
                onNewSale();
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
            setPrintMessage(result.transport === 'NETWORK' ? t.printedOn(result.printer) : t.printBrowserHint);
        }
        catch (caught) {
            setPrintError(isAlreadyPrinted(caught) ? t.printedHint : t.printError(errorMessage(caught)));
        }
        finally {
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
            setPrintMessage(result.transport === 'NETWORK'
                ? `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printedOn(result.printer)}`
                : `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printBrowserHint}`);
        }
        catch (caught) {
            setCopyError(t.printError(errorMessage(caught)));
        }
        finally {
            setCopying(false);
        }
    };
    const used = payments.filter((row) => Number(row.amount) > 0);
    const methodName = (cd) => methods.find((method) => method.cd === cd)?.name ?? cd;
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
    const rows = [
        ['Total paid', `RWF ${formatAmount(sale.invoice.totals.totAmt)}`],
        ['Payment method', methodText],
        [
            cashTendered.greaterThan(0) ? 'Cash tendered' : 'Amount tendered',
            `RWF ${formatAmount(cashTendered.greaterThan(0) ? cashTendered : tendered)}`,
        ],
        ['Receipt number', receiptNo, 'mono'],
        ['Invoice', `${label} ${sale.invoice.invcNo}`, 'mono'],
        ...(when || cashier
            ? [[cashier ? 'Date · cashier' : 'Date', [when, cashier].filter(Boolean).join(' · ')]]
            : []),
    ];
    return (_jsx("div", { className: "fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm", children: _jsxs("div", { role: "dialog", "aria-modal": "true", "aria-label": "Sale confirmed", className: "grid max-h-[calc(100vh-24px)] w-full max-w-md gap-3 overflow-y-auto rounded-3xl bg-white px-6 py-5 text-center shadow-pop", children: [_jsx("span", { className: "mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 ring-4 ring-emerald-50", "aria-hidden": true, children: _jsx("span", { className: "flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white", children: _jsx(Check, { className: "h-5 w-5", strokeWidth: 3 }) }) }), _jsxs("div", { children: [_jsx("h2", { className: "text-xl font-bold tracking-tight text-slate-900", children: trainingMode ? 'Training sale signed' : 'Payment successful!' }), _jsx("p", { className: "mt-1 text-xs text-slate-600", children: trainingMode
                                ? 'The VSDC signed this training receipt. It is not an official receipt.'
                                : 'The VSDC signed the sale. Give the customer their change and receipt.' })] }), _jsxs("div", { className: "rounded-2xl bg-brand-600 px-5 py-3 text-white", children: [_jsx("p", { className: "text-xs font-semibold text-white/85", children: "Change due" }), _jsxs("p", { className: "font-mono text-2xl font-bold tracking-tight", "data-testid": "receipt-change", children: ["RWF ", formatAmount(change)] })] }), _jsx("dl", { className: "divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left text-xs", children: rows.map(([label, value, style]) => (_jsxs("div", { className: "flex items-center justify-between gap-4 py-1.5", children: [_jsx("dt", { className: "text-slate-500", children: label }), _jsx("dd", { className: clsx('text-right font-semibold text-slate-900', style === 'mono' &&
                                    'rounded-md bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200'), children: value })] }, label))) }), signature?.sdcId && (_jsxs("p", { className: "flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800", children: [_jsx(ShieldCheck, { className: "h-4 w-4", "aria-hidden": true }), " Signed by the VSDC \u00B7 SDC ID", ' ', signature.sdcId] })), _jsxs("button", { type: "button", onClick: () => setShowReceipt((open) => !open), "aria-expanded": showReceipt, className: "-my-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-brand-700 hover:text-brand-600", children: [showReceipt ? 'Hide receipt' : 'View receipt', ' ', _jsx(ChevronDown, { className: clsx('h-4 w-4 transition', showReceipt && 'rotate-180'), "aria-hidden": true })] }), showReceipt && (_jsx("div", { className: "flex max-h-[300px] justify-center overflow-y-auto rounded-xl bg-slate-100 p-3", children: _jsx(ReceiptPreview, { text: sale.receiptText, width: sale.receiptText.split('\n').some((line) => line.length > 40) ? 48 : 40 }) })), !trainingMode && copyReceipt && (_jsxs("section", { "aria-label": t.copyPreview, className: "space-y-2", children: [_jsxs("p", { className: "text-xs font-semibold text-slate-700", children: [t.copyPreview, ": ", copyReceipt.label, " ", copyReceipt.invcNo] }), _jsx("div", { className: "flex max-h-[300px] justify-center overflow-y-auto rounded-xl bg-slate-100 p-3", children: _jsx(ReceiptPreview, { text: copyReceipt.text, width: copyReceipt.text.split('\n').some((line) => line.length > 40) ? 48 : 40 }) })] })), _jsxs("div", { className: "flex items-center justify-center gap-2 text-[11px] font-semibold text-slate-600", children: [_jsx("span", { children: "Paper" }), _jsx("div", { role: "group", "aria-label": "Invoice paper", className: "inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5", children: ['MM80', 'A4'].map((option) => (_jsx("button", { type: "button", "aria-pressed": format === option, onClick: () => setFormat(option), className: clsx('rounded-md px-2.5 py-1 text-[11px] font-semibold transition', format === option
                                    ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200'
                                    : 'text-slate-500 hover:text-slate-700'), children: option === 'A4' ? 'A4' : '80 mm' }, option))) })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("button", { type: "button", className: "inline-flex h-10 items-center justify-center gap-2 rounded-xl border-2 border-brand-600 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60", disabled: printing, onClick: () => void print(), children: [_jsx(Printer, { className: "h-5 w-5", "aria-hidden": true }), " ", printing ? t.printing : 'Print receipt'] }), _jsxs("button", { type: "button", className: "inline-flex h-10 items-center justify-center gap-2 rounded-xl border-2 border-brand-600 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60", disabled: downloading, onClick: () => void downloadPdf(), children: [_jsx(Download, { className: "h-5 w-5", "aria-hidden": true }), ' ', downloading ? 'Downloading…' : 'Download invoice', _jsx("span", { className: "rounded bg-brand-100 px-1 py-px text-[10px] font-bold text-brand-700", children: "PDF" })] })] }), !trainingMode && _jsx(Can, { permission: PERMISSIONS.SALES_COPY, children: _jsxs("button", { type: "button", className: "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-orange-400 bg-orange-50 text-sm font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60", disabled: copying, onClick: () => void printCopy(), children: [_jsx(Printer, { className: "h-4 w-4", "aria-hidden": true }), copying ? t.creatingCopy : 'Reprint last receipt'] }) }), printMessage && (_jsx("p", { role: "status", className: "-mt-1 text-xs font-medium text-emerald-800", children: printMessage })), printError && (_jsx("p", { role: "alert", className: "-mt-1 text-xs font-medium text-rose-700", children: printError })), copyError && (_jsx("p", { role: "alert", className: "-mt-1 text-xs text-rose-700", children: copyError })), downloadError && (_jsx("p", { role: "alert", className: "-mt-1 text-xs font-medium text-rose-700", children: downloadError })), _jsxs("button", { type: "button", className: "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-brand-600 to-brand-700 text-base font-bold text-white hover:from-brand-500 hover:to-brand-600", onClick: onNewSale, autoFocus: true, children: [_jsx(Plus, { className: "h-5 w-5", "aria-hidden": true }), " New sale", _jsx("kbd", { className: "ml-1 rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold", children: "Enter" })] })] }) }));
}
//# sourceMappingURL=ReceiptScreen.js.map