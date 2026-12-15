import clsx from 'clsx';
import { AlertOctagon, AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Clock, Gauge, Receipt, ShoppingBasket, TrendingUp } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CODE_CLASSES, toKigaliIsoDate, type AttentionItem, type OverviewDto } from '@cmsr/shared';
import { useInvoiceApproved } from '@cmsr/shared/react';
import { Badge, Card, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { session } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { useRraCodes } from '../rra/api.js';
import { useOverview } from './useOverview.js';
import { formatRwf } from './useDashboard.js';

const t = en.home.overview;
const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function Change({ value, label }: { value: string | null; label: string }) {
  if (value === null) return <span className="text-xs text-slate-400">{label}: {t.noComparison.toLowerCase()}</span>;
  const up = Number(value) >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={clsx('inline-flex items-center gap-1 text-xs font-medium', up ? 'text-emerald-600' : 'text-red-600')}>
      <Icon className="h-3 w-3" aria-hidden /> {Math.abs(Number(value))}% <span className="font-normal text-slate-500">{label}</span>
    </span>
  );
}

function Kpi({ icon: Icon, label, value, children, tone }: { icon: typeof Gauge; label: string; value: string; children?: React.ReactNode; tone: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className={clsx('inline-flex h-9 w-9 items-center justify-center rounded-lg', tone)}><Icon className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="truncate text-xl font-semibold tabular-nums text-ink">{value}</p>
        </div>
      </div>
      {children && <div className="mt-3 space-y-1">{children}</div>}
    </Card>
  );
}

/** Bars for the 24 hours of the day, labelled every third hour. */
function HourChart({ rows }: { rows: OverviewDto['salesByHour'] }) {
  const values = rows.map((row) => Number(row.amount));
  const max = Math.max(...values, 0);
  if (max <= 0) return <p className="py-8 text-center text-sm text-slate-500">{t.byHourEmpty}</p>;
  return (
    <div role="img" aria-label={t.byHour} className="flex h-40 items-end gap-1">
      {rows.map((row, index) => {
        const value = values[index]!;
        return (
          <div key={row.hour} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <div
              className={clsx('w-full rounded-t', value < 0 ? 'bg-red-300' : 'bg-brand-500')}
              style={{ height: `${Math.max(2, (Math.abs(value) / max) * 100)}%`, opacity: value === 0 ? 0.15 : 1 }}
              title={`${String(row.hour).padStart(2, '0')}:00 · ${formatRwf(row.amount)}`}
            />
            <span className="h-3 text-[10px] leading-3 text-slate-400">{row.hour % 3 === 0 ? row.hour : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

function Attention({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-2 py-3 text-sm text-emerald-700">
        <CheckCircle2 className="h-5 w-5" aria-hidden /> {t.allClear}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => {
        const Icon = item.severity === 'critical' ? AlertOctagon : AlertTriangle;
        const text = t.items[item.code]?.(item.count, item.amount ? formatRwf(item.amount) : undefined) ?? item.code;
        return (
          <li key={item.code} className="flex items-center gap-3 py-2.5">
            <Icon className={clsx('h-5 w-5 shrink-0', item.severity === 'critical' ? 'text-red-600' : 'text-amber-500')} aria-hidden />
            <span className="min-w-0 flex-1 text-sm text-slate-800">{text}</span>
            <Link to={item.link} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-600 hover:underline">
              {t.open} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Home › Today at a glance (CMSR-79): the day of one branch, from the same numbers as the reports. */
export function OverviewSection() {
  const { user, activeBranchId } = useAuth();
  const queryClient = useQueryClient();
  const [branchId, setBranchId] = useState(activeBranchId ?? '');
  const [date, setDate] = useState(() => toKigaliIsoDate(new Date()));
  const overview = useOverview(branchId || null, date);
  const methods = useRraCodes(CODE_CLASSES.PAYMENT_METHOD);
  const methodName = new Map((methods.data ?? []).map((method) => [method.cd, method.name]));
  // A sale signed in one of the user's branches refreshes the overview at once (a poll every minute is the fallback).
  useInvoiceApproved({ getAccessToken: session.getAccessToken, enabled: Boolean(branchId), onApproved: () => void queryClient.invalidateQueries({ queryKey: ['dashboard', 'overview'] }) });
  const data = overview.data;
  const branches = (user?.branchIds ?? []).map((id) => {
    const branch = user?.branches?.find((b) => b.id === id);
    return { value: id, label: branch?.name ? `${branch.name}${branch.bhfId ? ` · ${branch.bhfId}` : ''}` : id };
  });

  return (
    <section className="space-y-4" aria-label={t.title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{t.title}</h2>
        <div className="flex flex-wrap items-end gap-3">
          {branches.length > 1 && (
            <label className="text-xs font-medium text-ink-label">
              {t.branch}
              <SearchSelect className="mt-1 w-56" aria-label={t.branch} value={branchId} onChange={setBranchId} options={branches} />
            </label>
          )}
          <label className="text-xs font-medium text-ink-label">
            {t.date}
            <input type="date" className="field-input mt-1 w-40" value={date} max={toKigaliIsoDate(new Date())} onChange={(event) => event.target.value && setDate(event.target.value)} />
          </label>
        </div>
      </div>
      {overview.isLoading && <LoadingState />}
      {overview.isError && <ErrorState message={t.loadError} onRetry={() => void overview.refetch()} />}
      {data && (
        <div className={clsx('space-y-4 transition-opacity', overview.isFetching && 'opacity-80')}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={TrendingUp} tone="bg-emerald-50 text-emerald-600" label={t.netSales} value={formatRwf(data.sales.today)}>
              <div><Change value={data.sales.changeVsYesterdayPct} label={t.vsYesterday} /></div>
              <div><Change value={data.sales.changeVsLastWeekPct} label={t.vsLastWeek} /></div>
            </Kpi>
            <Kpi icon={Receipt} tone="bg-brand-50 text-brand-600" label={t.receipts} value={String(data.receipts.NS + data.receipts.NR)}>
              <p className="text-xs text-slate-500">{t.receiptsHint(data.receipts.NS, data.receipts.NR)}</p>
              <p className="text-xs text-slate-400">{t.copies} {data.receipts.CS + data.receipts.CR} · {t.training} {data.receipts.TS + data.receipts.TR} · {t.proforma} {data.receipts.PS}</p>
            </Kpi>
            <Kpi icon={ShoppingBasket} tone="bg-violet-50 text-violet-600" label={t.averageBasket} value={data.averageBasket ? formatRwf(data.averageBasket) : '—'}>
              {!data.averageBasket && <p className="text-xs text-slate-400">{t.noSales}</p>}
            </Kpi>
            <Kpi icon={Gauge} tone="bg-orange-50 text-orange-500" label={t.grossMargin} value={data.margin.marginPct === null ? '—' : `${data.margin.marginPct}%`}>
              <p className="text-xs text-slate-500">{t.marginHint(formatRwf(data.margin.margin))}</p>
            </Kpi>
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="p-4 xl:col-span-2">
              <h3 className="mb-3 text-sm font-semibold text-ink">{t.byHour}</h3>
              <HourChart rows={data.salesByHour} />
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden /> {t.attention}</h3>
              <Attention items={data.attention} />
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold text-ink">{t.payments}</h3>
              {data.paymentsByMethod.length === 0 ? (
                <p className="py-4 text-sm text-slate-500">{t.paymentsEmpty}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-slate-500"><th className="py-1 text-left font-medium" /><th className="py-1 text-right font-medium">{t.sales}</th><th className="py-1 text-right font-medium">{t.refunds}</th></tr></thead>
                  <tbody>
                    {data.paymentsByMethod.map((row) => (
                      <tr key={row.methodCd} className="border-t border-slate-100">
                        <td className="py-1.5">{methodName.get(row.methodCd) ?? row.methodCd}</td>
                        <td className="py-1.5 text-right font-mono">{formatRwf(row.sales)}</td>
                        <td className="py-1.5 text-right font-mono text-slate-500">{Number(row.refunds) ? formatRwf(row.refunds) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold text-ink">{t.vat}</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-slate-500"><th className="py-1 text-left font-medium" /><th className="py-1 text-right font-medium">{t.taxable}</th><th className="py-1 text-right font-medium">{t.tax}</th></tr></thead>
                <tbody>
                  {data.vatByLabel.map((row) => (
                    <tr key={row.label} className="border-t border-slate-100">
                      <td className="py-1.5 font-mono">{row.label}</td>
                      <td className="py-1.5 text-right font-mono">{formatRwf(row.taxable)}</td>
                      <td className="py-1.5 text-right font-mono">{formatRwf(row.tax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card className="p-4 md:col-span-2 xl:col-span-1">
              <h3 className="mb-2 text-sm font-semibold text-ink">{t.topItems}</h3>
              {data.topItems.length === 0 ? (
                <p className="py-4 text-sm text-slate-500">{t.topEmpty}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-slate-500"><th className="py-1 text-left font-medium" /><th className="py-1 text-right font-medium">{t.qty}</th><th className="py-1 text-right font-medium">{t.amount}</th><th className="py-1 text-right font-medium">{t.margin}</th></tr></thead>
                  <tbody>
                    {data.topItems.map((row) => (
                      <tr key={row.itemId ?? row.name} className="border-t border-slate-100">
                        <td className="max-w-[10rem] truncate py-1.5" title={row.name}>{row.name}</td>
                        <td className="py-1.5 text-right font-mono">{Number(row.qty)}</td>
                        <td className="py-1.5 text-right font-mono">{formatRwf(row.amount)}</td>
                        <td className="py-1.5 text-right font-mono text-slate-500">{formatRwf(row.margin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <Card className="p-4">
              <p className="text-xs font-medium text-slate-500">{t.vsdc}</p>
              {data.vsdc ? (
                <>
                  <p className="mt-1"><Badge tone={data.vsdc.status === 'OK' ? 'green' : data.vsdc.status === 'DEGRADED' ? 'amber' : 'red'}>{t.vsdcStatus[data.vsdc.status]}</Badge></p>
                  <p className="mt-1 text-xs text-slate-500">{t.rraContact(data.vsdc.hoursSinceRraContact)}</p>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-500">{t.noDevice}</p>
              )}
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-slate-500">{t.outbox}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{data.outbox.pending + data.outbox.failed + data.outbox.dead}</p>
              <p className="text-xs text-slate-500">{t.outboxHint(data.outbox.pending, data.outbox.failed, data.outbox.dead)}</p>
            </Card>
            <Card className="p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500"><Clock className="h-3.5 w-3.5" aria-hidden /> {t.lastZ}</p>
              {data.lastZ ? (
                <p className="mt-1 text-sm text-slate-800">{t.lastZHint(data.lastZ.reportNo, new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.lastZ.at)))}</p>
              ) : (
                <p className="mt-1 text-sm text-slate-500">{t.noZ}</p>
              )}
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-slate-500">{t.receivables}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{formatRwf(data.receivablesDue.amount)}</p>
              <p className="text-xs text-slate-500">{t.dueHint(data.receivablesDue.count)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium text-slate-500">{t.payables}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{formatRwf(data.payablesDue.amount)}</p>
              <p className="text-xs text-slate-500">{t.dueHint(data.payablesDue.count)}</p>
            </Card>
          </div>
          <p className="text-right text-xs text-slate-400">{t.updated(stamp.format(new Date(data.generatedAt)))}</p>
        </div>
      )}
    </section>
  );
}
