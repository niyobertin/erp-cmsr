import clsx from 'clsx';
import { FileText, MonitorSmartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PERMISSIONS, type InvoiceStatus } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useTrainingInvoices } from './api.js';

const t = en.sales.training;
const PAGE_SIZE = 25;
const statusLabel = en.sales.statuses;
const tones: Record<InvoiceStatus, 'green' | 'amber' | 'red' | 'slate' | 'blue'> = {
  APPROVED: 'green',
  PENDING_SIGNATURE: 'amber',
  FAILED: 'red',
  DRAFT: 'slate',
  CANCELLED: 'slate',
  REFUNDED: 'blue',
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

export function TrainingDocumentsPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(search.trim(), 300);
  useEffect(() => setPage(1), [q, status]);
  const invoices = useTrainingInvoices({
    q: q || undefined,
    status: status || undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const total = invoices.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);

  return (
    <Can
      permission={[PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<FileText className="h-8 w-8" />}
          title={t.documentsTitle}
          description={t.documentsIntro}
          actions={
            <Can permission={[PERMISSIONS.SALES_TRAINING]}>
              <Link
                to="/sales/training"
                className="inline-flex h-control items-center gap-1.5 rounded-control bg-orange-500 px-3 text-sm font-medium text-white hover:bg-orange-600"
              >
                <MonitorSmartphone className="h-4 w-4" aria-hidden />
                {t.openTill}
              </Link>
            </Can>
          }
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
            <input
              className="field-input min-w-[240px] flex-1"
              placeholder={en.sales.search}
              aria-label={en.sales.search}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <SearchSelect
              className="w-48"
              aria-label={en.sales.columns.status}
              value={status}
              onChange={setStatus}
              options={[
                { value: '', label: en.sales.allStatuses },
                ...Object.entries(statusLabel).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          <div className="overflow-x-auto p-2">
            {invoices.isLoading && <LoadingState />}
            {invoices.isError && (
              <ErrorState
                message={invoices.error.message}
                onRetry={() => void invoices.refetch()}
              />
            )}
            {invoices.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {invoices.data && invoices.data.data.length > 0 && (
              <table
                className={clsx(
                  'w-full min-w-[780px] text-left text-sm',
                  invoices.isPlaceholderData && 'opacity-60',
                )}
              >
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="rounded-l-lg px-4 py-3">{en.sales.columns.invoice}</th>
                    <th className="px-4 py-3">{en.sales.columns.date}</th>
                    <th className="px-4 py-3">{en.sales.columns.customer}</th>
                    <th className="px-4 py-3 text-right">{en.sales.columns.total}</th>
                    <th className="px-4 py-3">{en.sales.issuedBy}</th>
                    <th className="rounded-r-lg px-4 py-3">{en.sales.columns.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.data.data.map((row) => (
                    <tr key={row.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-orange-800">
                        {row.label} {row.invcNo}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {when(row.confirmedAt ?? row.createdAt)}
                      </td>
                      <td className="px-4 py-3">{row.custName ?? en.sales.walkIn}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {money(row.totals.totAmt)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{row.issuedBy}</td>
                      <td className="px-4 py-3">
                        <Badge tone={tones[row.status]}>{statusLabel[row.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.sales.page(first, last, total)}</span>
              <span className="flex gap-2">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                  className="rounded border border-slate-200 px-3 py-1 disabled:opacity-40"
                >
                  {en.sales.previous}
                </button>
                <button
                  type="button"
                  disabled={last >= total}
                  onClick={() => setPage((value) => value + 1)}
                  className="rounded border border-slate-200 px-3 py-1 disabled:opacity-40"
                >
                  {en.sales.next}
                </button>
              </span>
            </div>
          )}
        </Card>
      </div>
    </Can>
  );
}
