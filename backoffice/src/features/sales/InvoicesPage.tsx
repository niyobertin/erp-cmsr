import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Copy, Download, Eye, FileText, Printer, Undo2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import {
  INVOICE_READ_PERMISSIONS,
  INVOICE_STATUSES,
  PERMISSIONS,
  type InvoiceStatus,
  type SalesInvoiceDto,
} from '@cmsr/shared';
import { Can, ReceiptPreview, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Detail } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { isAlreadyPrinted, printInvoiceInFormat } from '../../lib/printing.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { createInvoiceCopy, useInvoice, useInvoiceCopies, useInvoices } from './api.js';
import { canCopy, deliverReceipt } from './delivery.js';
import { RefundDialog } from './RefundDialog.js';
import { RefundDoneDialog } from './RefundDoneDialog.js';

const t = en.sales;
const PAGE_SIZE = 25;
const TONES: Record<InvoiceStatus, 'green' | 'amber' | 'red' | 'slate' | 'blue'> = {
  APPROVED: 'green',
  PENDING_SIGNATURE: 'amber',
  FAILED: 'red',
  DRAFT: 'slate',
  CANCELLED: 'slate',
  REFUNDED: 'blue',
};
/** One colour per document type, so sales, refunds, copies, training and proforma are told apart at a glance. */
const TYPE_TONES: Record<string, 'green' | 'red' | 'blue' | 'amber' | 'purple' | 'teal'> = {
  NS: 'green',
  NR: 'red',
  CS: 'blue',
  CR: 'amber',
  TS: 'purple',
  TR: 'purple',
  PS: 'teal',
};
const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Kigali',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso))
    : '—';
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sales › Invoices (CMSR-50): list and the read-only detail (signed invoices never change). */
export function InvoicesPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [refunded, setRefunded] = useState<SalesInvoiceDto | null>(null);
  const [page, setPage] = useState(1);
  const [creditOnly, setCreditOnly] = useState(false);
  const [owingOnly, setOwingOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [refundId, setRefundId] = useState<string | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();
  const mayRefund = usePermission(PERMISSIONS.SALES_REFUND);
  const mayCopy = usePermission(PERMISSIONS.SALES_COPY);
  const q = useDebouncedValue(search.trim(), 300);
  useEffect(() => setPage(1), [q, status, type, creditOnly, owingOnly]);
  const invoices = useInvoices({
    q: q || undefined,
    status: status || undefined,
    label: type || undefined,
    creditOnly,
    openBalance: owingOnly,
    page,
    pageSize: PAGE_SIZE,
  });
  const deliver = async (row: Parameters<typeof deliverReceipt>[0], how: 'download' | 'print', paper: 'A4' | 'MM80') => {
    try {
      const done = await deliverReceipt(row, how, paper);
      toast.success(t.handedOver(done.label, done.invcNo, done.copy));
    } catch (caught) {
      toast.error(t.deliverError(caught instanceof Error ? caught.message : en.common.error));
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
    }
  };
  const total = invoices.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);

  return (
    <Can
      permission={INVOICE_READ_PERMISSIONS}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<FileText className="h-8 w-8" />}
          title={t.listTitle}
          description={t.listIntro}
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
            <input
              className="field-input min-w-[240px] flex-1"
              placeholder={t.search}
              aria-label={t.search}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <SearchSelect
              className="w-48"
              aria-label={t.columns.type}
              value={type}
              onChange={setType}
              options={[{ value: '', label: t.typeFilter }, ...Object.entries(t.types).map(([value, label]) => ({ value, label }))]}
            />
            <SearchSelect
              className="w-48"
              aria-label={t.columns.status}
              value={status}
              onChange={setStatus}
              options={[
                { value: '', label: t.allStatuses },
                ...INVOICE_STATUSES.map((value) => ({ value, label: t.statuses[value] })),
              ]}
            />
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={creditOnly} onChange={(event) => setCreditOnly(event.target.checked)} />
              {t.credit.only}
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={owingOnly} onChange={(event) => setOwingOnly(event.target.checked)} />
              {t.credit.owing}
            </label>
          </div>
          <div className="p-2">
            {invoices.isLoading && <LoadingState />}
            {invoices.isError && (
              <ErrorState
                message={invoices.error.message}
                onRetry={() => void invoices.refetch()}
              />
            )}
            {invoices.data?.data.length === 0 && <EmptyState message={t.emptyList} />}
            {invoices.data && invoices.data.data.length > 0 && (
              <table
                className={clsx(
                  'w-full min-w-[820px] text-left text-sm',
                  invoices.isPlaceholderData && 'opacity-60',
                )}
              >
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="rounded-l-lg px-4 py-3">{t.columns.invoice}</th>
                    <th className="px-4 py-3">{t.columns.date}</th>
                    <th className="px-4 py-3">{t.columns.customer}</th>
                    <th className="px-4 py-3 text-right">{t.columns.total}</th>
                    <th className="px-4 py-3 text-right">{t.credit.balance}</th>
                    <th className="px-4 py-3">{t.columns.type}</th>
                    <th className="px-4 py-3">{t.columns.status}</th>
                    <th className="rounded-r-lg px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {invoices.data.data.map((row) => (
                    <tr
                      key={row.id}
                      className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50"
                      onClick={() => setOpenId(row.id)}
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">
                        <button
                          type="button"
                          className="underline-offset-2 hover:underline focus-visible:underline"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenId(row.id);
                          }}
                        >
                          {row.label} {row.invcNo}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {when(row.confirmedAt ?? row.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        {row.custName ?? <span className="text-slate-400">{t.walkIn}</span>}
                        {row.custTin && (
                          <span className="block font-mono text-xs text-slate-500">
                            TIN {row.custTin}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{money(row.totals.totAmt)}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {Number(row.openBalance) > 0 ? (
                          <>
                            {money(row.openBalance)}
                            {row.dueDate && (
                              <span className="block text-xs text-slate-500">
                                {t.credit.due} {row.dueDate}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge tone={TYPE_TONES[row.label] ?? 'slate'}>{t.types[row.label] ?? row.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <span title={row.rraResultMsg ?? undefined}>
                          <Badge tone={TONES[row.status]}>{t.statuses[row.status]}</Badge>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <RowMenu
                          label={t.actions}
                          items={[
                            { label: t.actionView, icon: <Eye className="h-4 w-4" />, onSelect: () => setOpenId(row.id) },
                            {
                              label: t.actionRefund,
                              icon: <Undo2 className="h-4 w-4" />,
                              disabled: !mayRefund || row.salesType !== 'NORMAL' || row.label !== 'NS' || row.status !== 'APPROVED',
                              hint: t.refundHint,
                              onSelect: () => setRefundId(row.id),
                              separated: true,
                            },
                            ...(['A4', 'MM80'] as const).flatMap((paper) => {
                              const copyNext = canCopy(row) && Boolean(row.printedAt);
                              const blocked = copyNext && !mayCopy;
                              return [
                                {
                                  label: `${paper === 'A4' ? t.actionDownloadA4 : t.actionDownload80}${copyNext ? t.copyNote : ''}`,
                                  icon: <Download className="h-4 w-4" />,
                                  disabled: blocked,
                                  hint: t.printCopy,
                                  onSelect: () => void deliver(row, 'download', paper),
                                },
                                {
                                  label: `${paper === 'A4' ? t.actionPrintA4 : t.actionPrint80}${copyNext ? t.copyNote : ''}`,
                                  icon: <Printer className="h-4 w-4" />,
                                  disabled: blocked,
                                  hint: t.printCopy,
                                  onSelect: () => void deliver(row, 'print', paper),
                                },
                              ];
                            }),
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{t.page(first, last, total)}</span>
              <span className="flex gap-1.5">
                <IconAction
                  label={t.previous}
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </IconAction>
                <IconAction
                  label={t.next}
                  disabled={last >= total}
                  onClick={() => setPage((value) => value + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </IconAction>
              </span>
            </div>
          )}
        </Card>
        <RefundDialog
          invoiceId={refundId}
          onClose={() => setRefundId(null)}
          onDone={(refund) => {
            setRefunded(refund);
            void queryClient.invalidateQueries({ queryKey: ['invoices'] });
          }}
        />
        <RefundDoneDialog refund={refunded} onClose={() => setRefunded(null)} onDeliver={deliver} />
        <InvoiceDrawer id={openId} onClose={() => setOpenId(null)} onOpenOther={setOpenId} />
      </div>
    </Can>
  );
}

/** Read-only: approved invoices are corrected only by refunds (step 36) and reprinted as copies (step 37). */
function InvoiceDrawer({
  id,
  onClose,
  onOpenOther,
}: {
  id: string | null;
  onClose: () => void;
  onOpenOther: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const invoice = useInvoice(id);
  const original = useInvoice(invoice.data?.originalInvoiceId ?? null);
  const copies = useInvoiceCopies(id);
  const row = invoice.data;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [format, setFormat] = useState<'A4' | 'MM80'>('A4');
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copyReceipt, setCopyReceipt] = useState<{
    id: string;
    label: string;
    invcNo: number;
    text: string;
  } | null>(null);
  const [tab, setTab] = useState<'details' | 'copies'>('details');
  useEffect(() => {
    setDownloadError(null);
    setPrintError(null);
    setPrintMessage(null);
    setCopyError(null);
    setCopyReceipt(null);
    setTab('details');
  }, [id]);
  const downloadPdf = async () => {
    if (!row) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const done = await deliverReceipt(row, 'download', format);
      setPrintMessage(t.handedOver(done.label, done.invcNo, done.copy));
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setDownloading(false);
    }
  };
  const print = async () => {
    if (!row) return;
    setPrinting(true);
    setPrintError(null);
    setPrintMessage(null);
    try {
      const result = await printInvoiceInFormat(row.id, format);
      setPrintMessage(
        result.transport === 'NETWORK' ? t.printedOn(result.printer) : t.printBrowserHint,
      );
    } catch (caught) {
      setPrintError(
        isAlreadyPrinted(caught)
          ? t.printedHint
          : t.printError(caught instanceof Error ? caught.message : en.common.error),
      );
    } finally {
      setPrinting(false);
    }
  };
  const printCopy = async () => {
    if (!row) return;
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
      setPrintMessage(
        result.transport === 'NETWORK'
          ? `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printedOn(result.printer)}`
          : `${copy.invoice.label} ${copy.invoice.invcNo} · ${t.printBrowserHint}`,
      );
    } catch (caught) {
      setCopyError(t.printError(caught instanceof Error ? caught.message : en.common.error));
    } finally {
      setCopying(false);
    }
  };
  return (
    <Drawer
      open={Boolean(id)}
      onClose={onClose}
      title={row ? `${row.label} ${row.invcNo}` : t.listTitle}
      className="max-w-2xl"
    >
      <div className="space-y-5 p-5">
        {invoice.isLoading && <LoadingState />}
        {invoice.isError && <ErrorState message={invoice.error.message} />}
        {row && (
          <>
            <div
              role="tablist"
              aria-label="Invoice sections"
              className="flex gap-2 border-b border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'details'}
                onClick={() => setTab('details')}
                className={clsx(
                  'border-b-2 px-3 py-2 text-sm font-semibold',
                  tab === 'details'
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-slate-500',
                )}
              >
                {t.detailsTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'copies'}
                onClick={() => setTab('copies')}
                className={clsx(
                  'border-b-2 px-3 py-2 text-sm font-semibold',
                  tab === 'copies'
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-slate-500',
                )}
              >
                {t.copiesTab} ({copies.data?.length ?? 0})
              </button>
            </div>
            {tab === 'details' && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label={t.paper}
                    className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold"
                  >
                    {(['A4', 'MM80'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={format === option}
                        onClick={() => setFormat(option)}
                        className={clsx(
                          'rounded-md px-2.5 py-1 transition',
                          format === option
                            ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200'
                            : 'text-slate-500 hover:text-slate-700',
                        )}
                      >
                        {option === 'A4' ? t.paperA4 : t.paper80}
                      </button>
                    ))}
                  </div>
                  {row.receiptText && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Download className="h-4 w-4" />}
                      disabled={downloading}
                      onClick={() => void downloadPdf()}
                    >
                      {downloading ? t.downloadingPdf : t.downloadPdf}
                    </Button>
                  )}
                  {row.receiptText && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Printer className="h-4 w-4" />}
                      disabled={printing || Boolean(row.printedAt)}
                      title={row.printedAt ? t.printedHint : t.printOriginal}
                      onClick={() => void print()}
                    >
                      {printing ? t.printing : t.printOriginal}
                    </Button>
                  )}
                  <Can permission={PERMISSIONS.SALES_COPY}>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Copy className="h-4 w-4" />}
                      disabled={
                        copying ||
                        row.status !== 'APPROVED' ||
                        row.salesType !== 'NORMAL' ||
                        (row.label !== 'NS' && row.label !== 'NR')
                      }
                      title={t.printCopy}
                      onClick={() => void printCopy()}
                    >
                      {copying ? t.creatingCopy : t.printCopy}
                    </Button>
                  </Can>
                </div>
                {printMessage && (
                  <p role="status" className="text-xs font-medium text-emerald-800">
                    {printMessage}
                  </p>
                )}
                {printError && <ErrorState message={printError} />}
                {copyError && <ErrorState message={copyError} />}
                {downloadError && <ErrorState message={downloadError} />}
                {copyReceipt && (
                  <section aria-label={t.copyPreview} className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-800">
                      {t.copyPreview}: {copyReceipt.label} {copyReceipt.invcNo}
                    </h3>
                    <div className="flex justify-center rounded-xl bg-slate-100 p-4">
                      <ReceiptPreview
                        text={copyReceipt.text}
                        width={
                          copyReceipt.text.split('\n').some((line) => line.length > 40) ? 48 : 40
                        }
                        className="shadow-sm"
                      />
                    </div>
                  </section>
                )}
                <dl className="grid grid-cols-2 gap-4">
                  <Detail
                    label={t.columns.status}
                    value={<Badge tone={TONES[row.status]}>{t.statuses[row.status]}</Badge>}
                  />
                  <Detail label={t.columns.date} value={when(row.confirmedAt)} />
                  <Detail label={t.columns.customer} value={row.custName ?? t.walkIn} />
                  <Detail label="TIN" value={row.custTin} mono />
                  <Detail label={t.issuedBy} value={row.issuedBy} />
                  {row.originalInvoiceId && (
                    <Detail
                      label={t.refersTo}
                      value={
                        original.data ? (
                          <button
                            type="button"
                            className="font-mono font-semibold text-brand-700 underline-offset-2 hover:underline"
                            onClick={() => onOpenOther(original.data.id)}
                          >
                            {original.data.label} {original.data.invcNo}
                            {original.data.signature &&
                              ` · ${original.data.signature.rcptNo}/${original.data.signature.totRcptNo} ${original.data.signature.label}`}
                          </button>
                        ) : (
                          '…'
                        )
                      }
                    />
                  )}
                  <Detail label={t.columns.total} value={money(row.totals.totAmt)} mono />
                  {row.signature && (
                    <Detail
                      label={t.sdcReceipt}
                      value={`${row.signature.rcptNo}/${row.signature.totRcptNo} ${row.signature.label}`}
                      mono
                    />
                  )}
                  {row.signature && <Detail label="SDC ID" value={row.signature.sdcId} mono />}
                </dl>
                {row.status === 'FAILED' && (
                  <ErrorState message={t.failed(row.rraResultCd, row.rraResultMsg)} />
                )}
                {row.receiptText && (
                  <div className="flex justify-center rounded-xl bg-slate-100 p-4">
                    <ReceiptPreview
                      text={row.receiptText}
                      width={row.receiptText.split('\n').some((line) => line.length > 40) ? 48 : 40}
                      className="shadow-sm"
                    />
                  </div>
                )}
              </>
            )}
            {tab === 'copies' && (
              <section role="tabpanel" aria-label={t.copiesTab} className="space-y-3">
                {copies.isLoading && <LoadingState />}
                {copies.isError && (
                  <ErrorState
                    message={copies.error.message}
                    onRetry={() => void copies.refetch()}
                  />
                )}
                {copies.data?.length === 0 && <EmptyState message={t.noCopies} />}
                {copies.data?.map((copy) => (
                  <div
                    key={copy.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"
                  >
                    <div>
                      <p className="font-mono font-semibold text-brand-700">
                        {copy.label} {copy.invcNo}
                      </p>
                      <p className="text-xs text-slate-600">
                        {t.copyIssuedBy(copy.issuedBy)} · {when(copy.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-xs text-slate-700">
                        {copy.signature
                          ? `${t.sdcReceipt}: ${copy.signature.rcptNo}/${copy.signature.totRcptNo} ${copy.signature.label}`
                          : t.noCopySignature}
                      </p>
                      <Badge tone={TONES[copy.status]}>{t.statuses[copy.status]}</Badge>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-control-sm w-control-sm items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
