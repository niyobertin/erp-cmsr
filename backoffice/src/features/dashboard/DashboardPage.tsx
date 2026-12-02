import clsx from 'clsx';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Boxes,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  CirclePlus,
  FileText,
  Landmark,
  Layers,
  Package,
  PackageX,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  PERMISSIONS,
  kigaliDateParts,
  type DashboardKpi,
  type DashboardSummaryDto,
} from '@cmsr/shared';
import { usePermission } from '@cmsr/shared/react';
import { Badge, Card, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { hasNoWorkingBranch, needsSetup } from '../setup/needsSetup.js';
import { PerformanceChart } from './PerformanceChart.js';
import { bucketPerformance, formatRwf, useDashboardSummary } from './useDashboard.js';

const t = en.home;

type Tone = 'green' | 'blue' | 'violet' | 'orange';

const tileTone: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-600',
  blue: 'bg-brand-50 text-brand-600',
  violet: 'bg-violet-50 text-violet-600',
  orange: 'bg-orange-50 text-orange-500',
};

const actionTone: Record<Tone, string> = {
  green: 'bg-emerald-50/70 text-emerald-700 hover:bg-emerald-50 focus-visible:ring-emerald-300',
  blue: 'bg-brand-50/70 text-slate-800 hover:bg-brand-50 focus-visible:ring-brand-300',
  violet: 'bg-violet-50/70 text-slate-800 hover:bg-violet-50 focus-visible:ring-violet-300',
  orange: 'bg-orange-50/70 text-slate-800 hover:bg-orange-50 focus-visible:ring-orange-300',
};

const actionIcon: Record<Tone, string> = {
  green: 'text-emerald-600',
  blue: 'text-brand-600',
  violet: 'text-violet-600',
  orange: 'text-orange-500',
};

const SALES_COLOR = '#2563eb';
const PURCHASES_COLOR = '#8b5cf6';

const kigaliDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Kigali',
  month: 'short',
  day: 'numeric',
});
const kigaliStamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Kigali',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** A yyyy-MM-dd Kigali day as "Nov 5" (noon UTC is the same day in Kigali). */
const dayLabel = (isoDate: string) => kigaliDay.format(new Date(`${isoDate}T12:00:00Z`));

function Tile({ tone, icon: Icon }: { tone: Tone; icon: LucideIcon }) {
  return (
    <span
      className={clsx(
        'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl',
        tileTone[tone],
      )}
    >
      <Icon className="h-6 w-6" aria-hidden />
    </span>
  );
}

function CardTitle({ icon, title, aside }: { icon?: ReactNode; title: string; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon}
        <h2 className="truncate text-lg font-bold text-slate-900">{title}</h2>
      </div>
      {aside}
    </div>
  );
}

/** Greeting by the time of day in Kigali. */
function greetingFor(hour: number, name: string) {
  if (hour < 12) return t.greeting.morning(name);
  if (hour < 18) return t.greeting.afternoon(name);
  return t.greeting.evening(name);
}

function firstName(fullName: string | null | undefined, username: string | undefined) {
  const source = fullName?.trim() || username || '';
  return source.split(/\s+/)[0] ?? '';
}

export function DashboardPage() {
  const { user, activeBranchId } = useAuth();
  const toast = useToast();
  const canView = usePermission([PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW]);
  const summary = useDashboardSummary(activeBranchId, canView && !hasNoWorkingBranch(user));
  const hour = kigaliDateParts().hour;

  const actions: { label: string; tone: Tone; icon: LucideIcon }[] = [
    { label: t.actions.newSale, tone: 'green', icon: ShoppingCart },
    { label: t.actions.stockIn, tone: 'blue', icon: Package },
    { label: t.actions.expense, tone: 'violet', icon: Receipt },
    { label: t.actions.customerPayment, tone: 'green', icon: Users },
    { label: t.actions.supplierPayment, tone: 'blue', icon: Truck },
    { label: t.actions.addProduct, tone: 'orange', icon: CirclePlus },
  ];

  const period = summary.data?.period;
  const quickActions = (
    <Card className="p-5">
      <CardTitle title={t.quickActions} aside={<Badge tone="slate">{en.nav.soon}</Badge>} />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {actions.map(({ label, tone, icon: Icon }) => (
          <button
            key={label}
            type="button"
            onClick={() => toast.info(t.actionSoon(label))}
            title={t.actionSoon(label)}
            className={clsx(
              'flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-xl px-2 py-3 text-center text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2',
              actionTone[tone],
            )}
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/70">
              <Icon className={clsx('h-5 w-5', actionIcon[tone])} aria-hidden />
            </span>
            {label}
          </button>
        ))}
      </div>
    </Card>
  );

  let content: ReactNode;
  if (hasNoWorkingBranch(user)) content = null;
  else if (!canView) content = <Card className="p-5 text-sm text-slate-600">{t.noAccess}</Card>;
  else if (!activeBranchId)
    content = <Card className="p-5 text-sm text-slate-600">{t.noBranch}</Card>;
  else if (summary.isLoading) content = <LoadingState />;
  else if (summary.isError || !summary.data)
    content = <ErrorState message={t.loadError} onRetry={() => void summary.refetch()} />;
  else content = <DashboardFigures data={summary.data} quickActions={quickActions} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            {greetingFor(hour, firstName(user?.fullName, user?.username))}{' '}
            <span aria-hidden>👋</span>
          </h1>
          <p className="mt-0.5 text-lg text-slate-600">{t.subtitle}</p>
        </div>
        {period && (
          <button
            type="button"
            onClick={() => toast.info(t.periodSoon)}
            className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-left shadow-card transition hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            <CalendarDays className="h-5 w-5 text-slate-600" aria-hidden />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{t.thisMonth}</span>
              <span className="block text-xs text-slate-500">
                {`${dayLabel(period.from)} – ${dayLabel(period.to)}, ${period.to.slice(0, 4)}`}
              </span>
            </span>
            <ChevronDown className="ml-2 h-4 w-4 text-slate-500" aria-hidden />
          </button>
        )}
      </div>

      {hasNoWorkingBranch(user) && (
        <Card className="flex flex-wrap items-center gap-4 border-amber-200 bg-amber-50/60 p-5">
          <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">
              {needsSetup(user) ? en.setup.resume : en.setup.noBranchTitle}
            </p>
            <p className="text-sm text-slate-600">
              {needsSetup(user) ? en.setup.resumeText : en.setup.noBranchText}
            </p>
          </div>
          {needsSetup(user) && (
            <Link
              to="/setup"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
            >
              {en.setup.title} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          )}
        </Card>
      )}

      {content}
      {!summary.data && quickActions}
    </div>
  );
}

const SPARSE_LABELS = 7;

function KpiCard({
  label,
  tone,
  icon,
  kpi,
  upIsGood,
  vsLabel = false,
}: {
  label: string;
  tone: Tone;
  icon: LucideIcon;
  kpi: DashboardKpi;
  /** Whether a rise is good news (green) or bad news (red, e.g. expenses). */
  upIsGood: boolean;
  vsLabel?: boolean;
}) {
  const up = kpi.changePct !== null && !kpi.changePct.startsWith('-');
  const good = up === upIsGood;
  const Arrow = up ? ArrowUp : ArrowDown;
  return (
    <Card className="flex items-center gap-3 p-4">
      <Tile tone={tone} icon={icon} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-slate-600">{label}</p>
        <p className="truncate text-xl font-bold leading-tight tracking-tight text-slate-900">
          {formatRwf(kpi.amount)}
        </p>
        {kpi.changePct === null ? (
          <p className="mt-0.5 truncate text-sm text-slate-500">{t.noChange}</p>
        ) : (
          <p
            className={clsx(
              'mt-0.5 flex items-center gap-1 whitespace-nowrap text-sm font-semibold',
              good ? 'text-emerald-600' : 'text-red-600',
            )}
          >
            <Arrow className="h-4 w-4" aria-hidden />
            {`${up ? '+' : ''}${kpi.changePct}%`}
            {vsLabel && (
              <span className="truncate font-normal text-slate-600">{t.vsLastMonth}</span>
            )}
          </p>
        )}
      </div>
    </Card>
  );
}

function DashboardFigures({
  data,
  quickActions,
}: {
  data: DashboardSummaryDto;
  quickActions: ReactNode;
}) {
  const toast = useToast();
  const days = data.performance;
  const points = bucketPerformance(days);
  const labelEvery = Math.max(1, Math.ceil((days.length - 1) / (SPARSE_LABELS - 1)));
  const xLabels = days
    .filter((_, i) => i % labelEvery === 0 || i === days.length - 1)
    .map((p) => dayLabel(p.date));

  const txTone: Record<
    DashboardSummaryDto['recentTransactions'][number]['type'],
    { tone: Tone; icon: LucideIcon }
  > = {
    SALE: { tone: 'green', icon: ShoppingCart },
    PURCHASE: { tone: 'blue', icon: ShoppingCart },
    EXPENSE: { tone: 'violet', icon: Wallet },
  };
  const txText = (tx: DashboardSummaryDto['recentTransactions'][number]) =>
    tx.type === 'SALE'
      ? t.saleTo(tx.description)
      : tx.type === 'PURCHASE'
        ? t.purchaseFrom(tx.description)
        : tx.description;

  return (
    <>
      {/* KPI cards: 4 → 2 → 1 columns */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={t.kpi.sales}
          tone="green"
          icon={TrendingUp}
          kpi={data.kpis.sales}
          upIsGood
          vsLabel
        />
        <KpiCard
          label={t.kpi.purchases}
          tone="blue"
          icon={ShoppingCart}
          kpi={data.kpis.purchases}
          upIsGood
        />
        <KpiCard
          label={t.kpi.grossProfit}
          tone="violet"
          icon={Layers}
          kpi={data.kpis.grossProfit}
          upIsGood
        />
        <KpiCard
          label={t.kpi.expenses}
          tone="orange"
          icon={Wallet}
          kpi={data.kpis.expenses}
          upIsGood={false}
        />
      </div>

      {/* Performance chart + quick actions */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <CardTitle
            title={t.performance}
            aside={
              <div className="flex items-center gap-4 text-sm text-slate-600">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: SALES_COLOR }} />
                  {t.seriesSales}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: PURCHASES_COLOR }}
                  />
                  {t.seriesPurchases}
                </span>
              </div>
            }
          />
          <div className="mt-3">
            <PerformanceChart
              label={t.chartLabel}
              xLabels={xLabels}
              series={[
                {
                  label: t.seriesSales,
                  color: SALES_COLOR,
                  values: points.map((p) => p.sales),
                },
                {
                  label: t.seriesPurchases,
                  color: PURCHASES_COLOR,
                  values: points.map((p) => p.purchases),
                },
              ]}
            />
          </div>
        </Card>
        {quickActions}
      </div>

      {/* Cash, inventory, recent transactions */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-4">
            <Tile tone="blue" icon={Wallet} />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900">{t.cashBank}</h2>
              <p className="truncate text-2xl font-bold text-slate-900">
                {formatRwf(data.cash.total)}
              </p>
            </div>
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            {[
              { label: t.cashOnHand, value: data.cash.cashOnHand },
              { label: t.bankAccounts, value: data.cash.bank },
            ].map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-3 text-slate-700">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <Landmark className="h-4 w-4" aria-hidden />
                  </span>
                  {label}
                </dt>
                <dd className="font-semibold text-slate-900">{formatRwf(value)}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card className="p-5">
          <CardTitle icon={<Tile tone="blue" icon={Boxes} />} title={t.inventory} />
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-700">{t.totalItems}</dt>
              <dd className="font-semibold text-slate-900">
                {data.inventory.totalItems.toLocaleString('en-US')}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="flex items-center gap-2.5 text-slate-700">
                <CircleAlert className="h-4 w-4 text-amber-500" aria-hidden />
                {t.lowStock}
              </dt>
              <dd className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-600">
                {data.inventory.lowStock}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="flex items-center gap-2.5 text-slate-700">
                <PackageX className="h-4 w-4 text-pink-500" aria-hidden />
                {t.outOfStock}
              </dt>
              <dd className="rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-600">
                {data.inventory.outOfStock}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="flex items-center gap-2.5 text-slate-700">
                <Package className="h-4 w-4 text-teal-500" aria-hidden />
                {t.stockValue}
              </dt>
              <dd className="font-semibold text-slate-900">
                {formatRwf(data.inventory.stockValue)}
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="p-5 md:col-span-2 xl:col-span-1">
          <CardTitle
            icon={<FileText className="h-5 w-5 text-brand-600" aria-hidden />}
            title={t.recent}
            aside={
              <button
                type="button"
                onClick={() => toast.info(t.actionSoon(t.transactionsSoon))}
                className="text-sm font-semibold text-brand-600 hover:underline"
              >
                {t.viewAll}
              </button>
            }
          />
          {data.recentTransactions.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t.noTransactions}</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {data.recentTransactions.slice(0, 3).map((tx) => {
                const { tone, icon: Icon } = txTone[tx.type];
                const income = tx.type === 'SALE';
                return (
                  <li key={tx.id} className="flex items-center gap-3 py-2.5">
                    <span
                      className={clsx(
                        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                        tileTone[tone],
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-snug text-slate-800">
                        <span className="font-semibold text-slate-900">{tx.reference}</span>
                        {` – ${txText(tx)}`}
                      </p>
                      <p className="text-xs text-slate-500">
                        {kigaliStamp.format(new Date(tx.at))}
                      </p>
                    </div>
                    <p
                      className={clsx(
                        'shrink-0 text-sm font-semibold',
                        income ? 'text-emerald-600' : 'text-red-600',
                      )}
                    >
                      {`${income ? '+' : '-'} ${formatRwf(tx.amount)}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
