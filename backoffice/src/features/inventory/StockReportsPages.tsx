import clsx from 'clsx';
import { AlertTriangle, CalendarClock, CalendarDays, Download } from 'lucide-react';
import { useState } from 'react';
import { STOCK_COUNT_READ_PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { formatMoney } from '../reports/format.js';
import { useWarehouses } from './api.js';
import { useBatches, useClosingStock, useLowStock } from './countsApi.js';
import { downloadCsv, toCsv } from './csv.js';
import { formatQty } from './format.js';

const Th = ({ children, right }: { children: string; right?: boolean }) => (
  <th scope="col" className={clsx('px-4 py-3', right && 'text-right')}>
    {children}
  </th>
);

/** Colour and words for days left: red expired / today, amber within 30 days, green beyond. */
function daysTone(days: number | null): 'red' | 'amber' | 'green' | 'slate' {
  if (days === null) return 'slate';
  if (days <= 0) return 'red';
  return days <= 30 ? 'amber' : 'green';
}

/** Inventory › Expiry (CMSR-47): batches with stock, earliest first, colour-coded by days left. */
export function ExpiryPage() {
  const t = en.expiry;
  const { activeBranchId } = useAuth();
  const [within, setWithin] = useState('');
  const batches = useBatches(within);
  const label = (days: number | null) => (days === null ? t.noExpiry : days < 0 ? `${t.expired} · ${t.ago(-days)}` : days === 0 ? t.today : t.left(days));
  return (
    <Can permission={STOCK_COUNT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<CalendarClock className="h-8 w-8" />} title={t.title} description={t.intro} />
        {!activeBranchId ? (
          <EmptyState message={en.stockCounts.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex items-center gap-3 border-b border-slate-100 p-3">
              <select className="field-input w-52" aria-label={t.within} value={within} onChange={(event) => setWithin(event.target.value)}>
                <option value="">{t.anytime}</option>
                {[7, 30, 60, 90].map((days) => (
                  <option key={days} value={days}>
                    {t.within} {t.days(days)}
                  </option>
                ))}
              </select>
            </div>
            <div className="p-2">
              {batches.isLoading && <LoadingState />}
              {batches.isError && <ErrorState message={batches.error.message} onRetry={() => void batches.refetch()} />}
              {batches.data?.length === 0 && <EmptyState message={t.empty} />}
              {batches.data && batches.data.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <Th>{t.columns.item}</Th>
                        <Th>{t.columns.batch}</Th>
                        <Th>{t.columns.expiry}</Th>
                        <Th>{t.columns.daysLeft}</Th>
                        <Th right>{t.columns.qty}</Th>
                        <Th>{t.columns.warehouse}</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.data.map((batch) => (
                        <tr key={`${batch.itemId}-${batch.warehouseId}-${batch.batchNo}`} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3">
                            <span className="block font-medium text-slate-800">{batch.itemName}</span>
                            <span className="text-xs text-slate-500">{batch.itemCd}</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{batch.batchNo}</td>
                          <td className="px-4 py-3">{batch.expiryDate ?? '—'}</td>
                          <td className="px-4 py-3">
                            <Badge tone={daysTone(batch.daysLeft)}>{label(batch.daysLeft)}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono">{formatQty(batch.qty)}</td>
                          <td className="px-4 py-3">{batch.warehouseName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </Can>
  );
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date());

/** Inventory › Closing stock (CMSR-47): the ledger as it stood at the end of a chosen day. */
export function ClosingStockPage() {
  const t = en.closingStock;
  const { activeBranchId } = useAuth();
  const warehouses = useWarehouses();
  const [date, setDate] = useState(today());
  const [warehouseId, setWarehouseId] = useState('');
  const closing = useClosingStock(date, warehouseId);
  const exportCsv = () => {
    if (!closing.data) return;
    downloadCsv(
      `closing-stock-${closing.data.date}.csv`,
      toCsv([[t.columns.item, t.columns.code, t.columns.warehouse, t.columns.qty, t.columns.cost, t.columns.value], ...closing.data.rows.map((row) => [row.itemName, row.itemCd, row.warehouseName, row.qty, row.avgCost, row.value])]),
    );
  };
  return (
    <Can permission={STOCK_COUNT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<CalendarDays className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            closing.data && closing.data.rows.length > 0 ? (
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
                {t.export}
              </Button>
            ) : undefined
          }
        />
        {!activeBranchId ? (
          <EmptyState message={en.stockCounts.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-3">
              <label className="block text-sm font-semibold text-slate-800">
                {t.date}
                <input type="date" className="field-input mt-1 w-44" value={date} max={today()} onChange={(event) => setDate(event.target.value)} />
              </label>
              {(warehouses.data?.length ?? 0) > 1 && (
                <select className="field-input w-52" aria-label={t.warehouse} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                  <option value="">{t.allWarehouses}</option>
                  {warehouses.data?.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              )}
              {closing.data && (
                <p className="ml-auto text-sm text-slate-600">
                  {t.total}: <strong className="font-mono text-slate-900">{formatMoney(closing.data.totalValue)}</strong>
                </p>
              )}
            </div>
            <div className="p-2">
              {closing.isLoading && <LoadingState />}
              {closing.isError && <ErrorState message={closing.error.message} onRetry={() => void closing.refetch()} />}
              {closing.data?.rows.length === 0 && <EmptyState message={t.empty} />}
              {closing.data && closing.data.rows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <Th>{t.columns.item}</Th>
                        <Th>{t.columns.warehouse}</Th>
                        <Th right>{t.columns.qty}</Th>
                        <Th right>{t.columns.cost}</Th>
                        <Th right>{t.columns.value}</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {closing.data.rows.map((row) => (
                        <tr key={`${row.itemId}-${row.warehouseId}`} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3">
                            <span className="block font-medium text-slate-800">{row.itemName}</span>
                            <span className="text-xs text-slate-500">{row.itemCd}</span>
                          </td>
                          <td className="px-4 py-3">{row.warehouseName}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatQty(row.qty)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(row.avgCost)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(row.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </Can>
  );
}

/** Inventory › Low stock (CMSR-47): items below their safety quantity. */
export function LowStockPage() {
  const t = en.lowStock;
  const { activeBranchId } = useAuth();
  const low = useLowStock();
  return (
    <Can permission={STOCK_COUNT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<AlertTriangle className="h-8 w-8" />} title={t.title} description={t.intro} />
        {!activeBranchId ? (
          <EmptyState message={en.stockCounts.noBranch} />
        ) : (
          <Card className="overflow-hidden p-2">
            {low.isLoading && <LoadingState />}
            {low.isError && <ErrorState message={low.error.message} onRetry={() => void low.refetch()} />}
            {low.data?.length === 0 && <EmptyState message={t.empty} />}
            {low.data && low.data.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <caption className="sr-only">{t.title}</caption>
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <Th>{t.columns.item}</Th>
                      <Th>{t.columns.warehouse}</Th>
                      <Th right>{t.columns.qty}</Th>
                      <Th right>{t.columns.safety}</Th>
                      <Th right>{t.columns.short}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {low.data.map((row) => (
                      <tr key={`${row.itemId}-${row.warehouseId}`} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3">
                          <span className="block font-medium text-slate-800">{row.itemName}</span>
                          <span className="text-xs text-slate-500">{row.itemCd}</span>
                        </td>
                        <td className="px-4 py-3">{row.warehouseName}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatQty(row.qty)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatQty(row.safetyQty)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-red-600">{formatQty(row.shortBy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    </Can>
  );
}
