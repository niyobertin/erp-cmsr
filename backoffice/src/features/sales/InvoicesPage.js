import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Copy, Download, Eye, FileText, Printer } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { INVOICE_READ_PERMISSIONS, INVOICE_STATUSES, PERMISSIONS, } from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Detail } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { downloadInvoicePdf } from '../../lib/download.js';
import { isAlreadyPrinted, printInvoiceInFormat } from '../../lib/printing.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { createInvoiceCopy, useInvoice, useInvoiceCopies, useInvoices } from './api.js';
const t = en.sales;
const PAGE_SIZE = 25;
const TONES = {
    APPROVED: 'green',
    PENDING_SIGNATURE: 'amber',
    FAILED: 'red',
    DRAFT: 'slate',
    CANCELLED: 'slate',
    REFUNDED: 'blue',
};
const when = (iso) => iso
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Kigali',
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(new Date(iso))
    : '—';
const money = (value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Sales › Invoices (CMSR-50): list and the read-only detail (signed invoices never change). */
export function InvoicesPage() {
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [openId, setOpenId] = useState(null);
    const q = useDebouncedValue(search.trim(), 300);
    useEffect(() => setPage(1), [q, status]);
    const invoices = useInvoices({
        q: q || undefined,
        status: status || undefined,
        page,
        pageSize: PAGE_SIZE,
    });
    const total = invoices.data?.total ?? 0;
    const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const last = Math.min(page * PAGE_SIZE, total);
    return (_jsx(Can, { permission: INVOICE_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(FileText, { className: "h-8 w-8" }), title: t.listTitle, description: t.listIntro }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap gap-3 border-b border-slate-100 p-4", children: [_jsx("input", { className: "field-input min-w-[240px] flex-1", placeholder: t.search, "aria-label": t.search, value: search, onChange: (event) => setSearch(event.target.value) }), _jsx(SearchSelect, { className: "w-48", "aria-label": t.columns.status, value: status, onChange: setStatus, options: [
                                        { value: '', label: t.allStatuses },
                                        ...INVOICE_STATUSES.map((value) => ({ value, label: t.statuses[value] })),
                                    ] })] }), _jsxs("div", { className: "p-2", children: [invoices.isLoading && _jsx(LoadingState, {}), invoices.isError && (_jsx(ErrorState, { message: invoices.error.message, onRetry: () => void invoices.refetch() })), invoices.data?.data.length === 0 && _jsx(EmptyState, { message: t.emptyList }), invoices.data && invoices.data.data.length > 0 && (_jsxs("table", { className: clsx('w-full min-w-[820px] text-left text-sm', invoices.isPlaceholderData && 'opacity-60'), children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: t.columns.invoice }), _jsx("th", { className: "px-4 py-3", children: t.columns.date }), _jsx("th", { className: "px-4 py-3", children: t.columns.customer }), _jsx("th", { className: "px-4 py-3 text-right", children: t.columns.total }), _jsx("th", { className: "px-4 py-3", children: t.columns.status }), _jsx("th", { className: "rounded-r-lg px-4 py-3" })] }) }), _jsx("tbody", { children: invoices.data.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsxs("td", { className: "px-4 py-3 font-mono text-xs font-semibold text-brand-700", children: [row.label, " ", row.invcNo] }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-slate-600", children: when(row.confirmedAt ?? row.createdAt) }), _jsxs("td", { className: "px-4 py-3", children: [row.custName ?? _jsx("span", { className: "text-slate-400", children: t.walkIn }), row.custTin && (_jsxs("span", { className: "block font-mono text-xs text-slate-500", children: ["TIN ", row.custTin] }))] }), _jsx("td", { className: "px-4 py-3 text-right font-mono", children: money(row.totals.totAmt) }), _jsx("td", { className: "px-4 py-3", children: _jsx("span", { title: row.rraResultMsg ?? undefined, children: _jsx(Badge, { tone: TONES[row.status], children: t.statuses[row.status] }) }) }), _jsx("td", { className: "px-4 py-3 text-right", children: _jsx(IconAction, { label: t.open(row.invcNo), onClick: () => setOpenId(row.id), children: _jsx(Eye, { className: "h-4 w-4" }) }) })] }, row.id))) })] }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(first, last, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(IconAction, { label: t.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(IconAction, { label: t.next, disabled: last >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), _jsx(InvoiceDrawer, { id: openId, onClose: () => setOpenId(null) })] }) }));
}
/** Read-only: approved invoices are corrected only by refunds (step 36) and reprinted as copies (step 37). */
function InvoiceDrawer({ id, onClose }) {
    const queryClient = useQueryClient();
    const invoice = useInvoice(id);
    const copies = useInvoiceCopies(id);
    const row = invoice.data;
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState(null);
    const [format, setFormat] = useState('A4');
    const [printing, setPrinting] = useState(false);
    const [printError, setPrintError] = useState(null);
    const [printMessage, setPrintMessage] = useState(null);
    const [copying, setCopying] = useState(false);
    const [copyError, setCopyError] = useState(null);
    const [copyReceipt, setCopyReceipt] = useState(null);
    const [tab, setTab] = useState('details');
    useEffect(() => {
        setDownloadError(null);
        setPrintError(null);
        setPrintMessage(null);
        setCopyError(null);
        setCopyReceipt(null);
        setTab('details');
    }, [id]);
    const downloadPdf = async () => {
        if (!row)
            return;
        setDownloading(true);
        setDownloadError(null);
        try {
            await downloadInvoicePdf(row, format);
        }
        catch (caught) {
            setDownloadError(caught instanceof Error ? caught.message : en.common.error);
        }
        finally {
            setDownloading(false);
        }
    };
    const print = async () => {
        if (!row)
            return;
        setPrinting(true);
        setPrintError(null);
        setPrintMessage(null);
        try {
            const result = await printInvoiceInFormat(row.id, format);
            setPrintMessage(result.transport === 'NETWORK' ? t.printedOn(result.printer) : t.printBrowserHint);
        }
        catch (caught) {
            setPrintError(isAlreadyPrinted(caught)
                ? t.printedHint
                : t.printError(caught instanceof Error ? caught.message : en.common.error));
        }
        finally {
            setPrinting(false);
        }
    };
    const printCopy = async () => {
        if (!row)
            return;
        setCopying(true);
        setCopyError(null);
        setPrintError(null);
        setPrintMessage(null);
        try {
            const copy = await createInvoiceCopy(row.id, crypto.randomUUID());
            setCopyReceipt({
                id: copy.invoice.id,
                label: copy.invoice.label,
                invcNo: copy.invoice.invcNo,
                text: copy.receiptText,
            });
            setTab('details');
            await queryClient.invalidateQueries({ queryKey: ['invoices', 'copies', id] });
            const result = await printInvoiceInFormat(copy.invoice.id, format);
            setPrintMessage(result.transport === 'NETWORK'
                ? `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printedOn(result.printer)}`
                : `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printBrowserHint}`);
        }
        catch (caught) {
            setCopyError(t.printError(caught instanceof Error ? caught.message : en.common.error));
        }
        finally {
            setCopying(false);
        }
    };
    return (_jsx(Drawer, { open: Boolean(id), onClose: onClose, title: row ? `${row.label} ${row.invcNo}` : t.listTitle, className: "max-w-2xl", children: _jsxs("div", { className: "space-y-5 p-5", children: [invoice.isLoading && _jsx(LoadingState, {}), invoice.isError && _jsx(ErrorState, { message: invoice.error.message }), row && (_jsxs(_Fragment, { children: [_jsxs("div", { role: "tablist", "aria-label": "Invoice sections", className: "flex gap-2 border-b border-slate-200", children: [_jsx("button", { type: "button", role: "tab", "aria-selected": tab === 'details', onClick: () => setTab('details'), className: clsx('border-b-2 px-3 py-2 text-sm font-semibold', tab === 'details'
                                        ? 'border-brand-600 text-brand-700'
                                        : 'border-transparent text-slate-500'), children: t.detailsTab }), _jsxs("button", { type: "button", role: "tab", "aria-selected": tab === 'copies', onClick: () => setTab('copies'), className: clsx('border-b-2 px-3 py-2 text-sm font-semibold', tab === 'copies'
                                        ? 'border-brand-600 text-brand-700'
                                        : 'border-transparent text-slate-500'), children: [t.copiesTab, " (", copies.data?.length ?? 0, ")"] })] }), tab === 'details' && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsx("div", { role: "group", "aria-label": t.paper, className: "inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold", children: ['A4', 'MM80'].map((option) => (_jsx("button", { type: "button", "aria-pressed": format === option, onClick: () => setFormat(option), className: clsx('rounded-md px-2.5 py-1 transition', format === option
                                                    ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200'
                                                    : 'text-slate-500 hover:text-slate-700'), children: option === 'A4' ? t.paperA4 : t.paper80 }, option))) }), row.receiptText && (_jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(Download, { className: "h-4 w-4" }), disabled: downloading, onClick: () => void downloadPdf(), children: downloading ? t.downloadingPdf : t.downloadPdf })), row.receiptText && (_jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(Printer, { className: "h-4 w-4" }), disabled: printing || Boolean(row.printedAt), title: row.printedAt ? t.printedHint : t.printOriginal, onClick: () => void print(), children: printing ? t.printing : t.printOriginal })), _jsx(Can, { permission: PERMISSIONS.SALES_COPY, children: _jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(Copy, { className: "h-4 w-4" }), disabled: copying ||
                                                    row.status !== 'APPROVED' ||
                                                    row.salesType !== 'NORMAL' ||
                                                    (row.label !== 'NS' && row.label !== 'NR'), title: t.printCopy, onClick: () => void printCopy(), children: copying ? t.creatingCopy : t.printCopy }) })] }), printMessage && (_jsx("p", { role: "status", className: "text-xs font-medium text-emerald-800", children: printMessage })), printError && _jsx(ErrorState, { message: printError }), copyError && _jsx(ErrorState, { message: copyError }), downloadError && _jsx(ErrorState, { message: downloadError }), copyReceipt && (_jsxs("section", { "aria-label": t.copyPreview, className: "space-y-2", children: [_jsxs("h3", { className: "text-sm font-semibold text-slate-800", children: [t.copyPreview, ": ", copyReceipt.label, " ", copyReceipt.invcNo] }), _jsx("div", { className: "flex justify-center rounded-xl bg-slate-100 p-4", children: _jsx(ReceiptPreview, { text: copyReceipt.text, width: copyReceipt.text.split('\n').some((line) => line.length > 40) ? 48 : 40, className: "shadow-sm" }) })] })), _jsxs("dl", { className: "grid grid-cols-2 gap-4", children: [_jsx(Detail, { label: t.columns.status, value: _jsx(Badge, { tone: TONES[row.status], children: t.statuses[row.status] }) }), _jsx(Detail, { label: t.columns.date, value: when(row.confirmedAt) }), _jsx(Detail, { label: t.columns.customer, value: row.custName ?? t.walkIn }), _jsx(Detail, { label: "TIN", value: row.custTin, mono: true }), _jsx(Detail, { label: t.issuedBy, value: row.issuedBy }), _jsx(Detail, { label: t.columns.total, value: money(row.totals.totAmt), mono: true }), row.signature && (_jsx(Detail, { label: t.sdcReceipt, value: `${row.signature.rcptNo}/${row.signature.totRcptNo} ${row.signature.label}`, mono: true })), row.signature && _jsx(Detail, { label: "SDC ID", value: row.signature.sdcId, mono: true })] }), row.status === 'FAILED' && (_jsx(ErrorState, { message: t.failed(row.rraResultCd, row.rraResultMsg) })), row.receiptText && (_jsx("div", { className: "flex justify-center rounded-xl bg-slate-100 p-4", children: _jsx(ReceiptPreview, { text: row.receiptText, width: row.receiptText.split('\n').some((line) => line.length > 40) ? 48 : 40, className: "shadow-sm" }) }))] })), tab === 'copies' && (_jsxs("section", { role: "tabpanel", "aria-label": t.copiesTab, className: "space-y-3", children: [copies.isLoading && _jsx(LoadingState, {}), copies.isError && (_jsx(ErrorState, { message: copies.error.message, onRetry: () => void copies.refetch() })), copies.data?.length === 0 && _jsx(EmptyState, { message: t.noCopies }), copies.data?.map((copy) => (_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm", children: [_jsxs("div", { children: [_jsxs("p", { className: "font-mono font-semibold text-brand-700", children: [copy.label, " ", copy.invcNo] }), _jsxs("p", { className: "text-xs text-slate-600", children: [t.copyIssuedBy(copy.issuedBy), " \u00B7 ", when(copy.createdAt)] })] }), _jsxs("div", { className: "text-right", children: [_jsx("p", { className: "font-mono text-xs text-slate-700", children: copy.signature
                                                        ? `${t.sdcReceipt}: ${copy.signature.rcptNo}/${copy.signature.totRcptNo} ${copy.signature.label}`
                                                        : t.noCopySignature }), _jsx(Badge, { tone: TONES[copy.status], children: t.statuses[copy.status] })] })] }, copy.id)))] }))] }))] }) }));
}
function IconAction({ label, onClick, disabled, children, }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-brand-300 hover:text-brand-600 disabled:opacity-40", children: children }));
}
//# sourceMappingURL=InvoicesPage.js.map