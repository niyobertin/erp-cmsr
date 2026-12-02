import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Boxes, CalendarDays, ChevronDown, CircleAlert, CirclePlus, FileText, Landmark, Layers, Package, PackageX, Receipt, ShoppingCart, TrendingUp, Truck, Users, Wallet, } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PERMISSIONS, kigaliDateParts, } from '@cmsr/shared';
import { usePermission } from '@cmsr/shared/react';
import { Badge, Card, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { hasNoWorkingBranch, needsSetup } from '../setup/needsSetup.js';
import { PerformanceChart } from './PerformanceChart.js';
import { bucketPerformance, formatRwf, useDashboardSummary } from './useDashboard.js';
const t = en.home;
const tileTone = {
    green: 'bg-emerald-50 text-emerald-600',
    blue: 'bg-brand-50 text-brand-600',
    violet: 'bg-violet-50 text-violet-600',
    orange: 'bg-orange-50 text-orange-500',
};
const actionTone = {
    green: 'bg-emerald-50/70 text-emerald-700 hover:bg-emerald-50 focus-visible:ring-emerald-300',
    blue: 'bg-brand-50/70 text-slate-800 hover:bg-brand-50 focus-visible:ring-brand-300',
    violet: 'bg-violet-50/70 text-slate-800 hover:bg-violet-50 focus-visible:ring-violet-300',
    orange: 'bg-orange-50/70 text-slate-800 hover:bg-orange-50 focus-visible:ring-orange-300',
};
const actionIcon = {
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
const dayLabel = (isoDate) => kigaliDay.format(new Date(`${isoDate}T12:00:00Z`));
function Tile({ tone, icon: Icon }) {
    return (_jsx("span", { className: clsx('inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', tileTone[tone]), children: _jsx(Icon, { className: "h-6 w-6", "aria-hidden": true }) }));
}
function CardTitle({ icon, title, aside }) {
    return (_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsxs("div", { className: "flex min-w-0 items-center gap-3", children: [icon, _jsx("h2", { className: "truncate text-lg font-bold text-slate-900", children: title })] }), aside] }));
}
/** Greeting by the time of day in Kigali. */
function greetingFor(hour, name) {
    if (hour < 12)
        return t.greeting.morning(name);
    if (hour < 18)
        return t.greeting.afternoon(name);
    return t.greeting.evening(name);
}
function firstName(fullName, username) {
    const source = fullName?.trim() || username || '';
    return source.split(/\s+/)[0] ?? '';
}
export function DashboardPage() {
    const { user, activeBranchId } = useAuth();
    const toast = useToast();
    const canView = usePermission([PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW]);
    const summary = useDashboardSummary(activeBranchId, canView && !hasNoWorkingBranch(user));
    const hour = kigaliDateParts().hour;
    const actions = [
        { label: t.actions.newSale, tone: 'green', icon: ShoppingCart },
        { label: t.actions.stockIn, tone: 'blue', icon: Package },
        { label: t.actions.expense, tone: 'violet', icon: Receipt },
        { label: t.actions.customerPayment, tone: 'green', icon: Users },
        { label: t.actions.supplierPayment, tone: 'blue', icon: Truck },
        { label: t.actions.addProduct, tone: 'orange', icon: CirclePlus },
    ];
    const period = summary.data?.period;
    const quickActions = (_jsxs(Card, { className: "p-5", children: [_jsx(CardTitle, { title: t.quickActions, aside: _jsx(Badge, { tone: "slate", children: en.nav.soon }) }), _jsx("div", { className: "mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3", children: actions.map(({ label, tone, icon: Icon }) => (_jsxs("button", { type: "button", onClick: () => toast.info(t.actionSoon(label)), title: t.actionSoon(label), className: clsx('flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-xl px-2 py-3 text-center text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2', actionTone[tone]), children: [_jsx("span", { className: "inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/70", children: _jsx(Icon, { className: clsx('h-5 w-5', actionIcon[tone]), "aria-hidden": true }) }), label] }, label))) })] }));
    let content;
    if (hasNoWorkingBranch(user))
        content = null;
    else if (!canView)
        content = _jsx(Card, { className: "p-5 text-sm text-slate-600", children: t.noAccess });
    else if (!activeBranchId)
        content = _jsx(Card, { className: "p-5 text-sm text-slate-600", children: t.noBranch });
    else if (summary.isLoading)
        content = _jsx(LoadingState, {});
    else if (summary.isError || !summary.data)
        content = _jsx(ErrorState, { message: t.loadError, onRetry: () => void summary.refetch() });
    else
        content = _jsx(DashboardFigures, { data: summary.data, quickActions: quickActions });
    return (_jsxs("div", { className: "space-y-5", children: [_jsxs("div", { className: "flex flex-wrap items-start justify-between gap-4", children: [_jsxs("div", { children: [_jsxs("h1", { className: "text-3xl font-bold tracking-tight text-slate-900", children: [greetingFor(hour, firstName(user?.fullName, user?.username)), ' ', _jsx("span", { "aria-hidden": true, children: "\uD83D\uDC4B" })] }), _jsx("p", { className: "mt-0.5 text-lg text-slate-600", children: t.subtitle })] }), period && (_jsxs("button", { type: "button", onClick: () => toast.info(t.periodSoon), className: "flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-left shadow-card transition hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300", children: [_jsx(CalendarDays, { className: "h-5 w-5 text-slate-600", "aria-hidden": true }), _jsxs("span", { children: [_jsx("span", { className: "block text-sm font-semibold text-slate-900", children: t.thisMonth }), _jsx("span", { className: "block text-xs text-slate-500", children: `${dayLabel(period.from)} – ${dayLabel(period.to)}, ${period.to.slice(0, 4)}` })] }), _jsx(ChevronDown, { className: "ml-2 h-4 w-4 text-slate-500", "aria-hidden": true })] }))] }), hasNoWorkingBranch(user) && (_jsxs(Card, { className: "flex flex-wrap items-center gap-4 border-amber-200 bg-amber-50/60 p-5", children: [_jsx(AlertTriangle, { className: "h-6 w-6 shrink-0 text-amber-600", "aria-hidden": true }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("p", { className: "font-semibold text-slate-900", children: needsSetup(user) ? en.setup.resume : en.setup.noBranchTitle }), _jsx("p", { className: "text-sm text-slate-600", children: needsSetup(user) ? en.setup.resumeText : en.setup.noBranchText })] }), needsSetup(user) && (_jsxs(Link, { to: "/setup", className: "inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline", children: [en.setup.title, " ", _jsx(ArrowRight, { className: "h-4 w-4", "aria-hidden": true })] }))] })), content, !summary.data && quickActions] }));
}
const SPARSE_LABELS = 7;
function KpiCard({ label, tone, icon, kpi, upIsGood, vsLabel = false, }) {
    const up = kpi.changePct !== null && !kpi.changePct.startsWith('-');
    const good = up === upIsGood;
    const Arrow = up ? ArrowUp : ArrowDown;
    return (_jsxs(Card, { className: "flex items-center gap-3 p-4", children: [_jsx(Tile, { tone: tone, icon: icon }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("p", { className: "truncate text-sm text-slate-600", children: label }), _jsx("p", { className: "truncate text-xl font-bold leading-tight tracking-tight text-slate-900", children: formatRwf(kpi.amount) }), kpi.changePct === null ? (_jsx("p", { className: "mt-0.5 truncate text-sm text-slate-500", children: t.noChange })) : (_jsxs("p", { className: clsx('mt-0.5 flex items-center gap-1 whitespace-nowrap text-sm font-semibold', good ? 'text-emerald-600' : 'text-red-600'), children: [_jsx(Arrow, { className: "h-4 w-4", "aria-hidden": true }), `${up ? '+' : ''}${kpi.changePct}%`, vsLabel && (_jsx("span", { className: "truncate font-normal text-slate-600", children: t.vsLastMonth }))] }))] })] }));
}
function DashboardFigures({ data, quickActions, }) {
    const toast = useToast();
    const days = data.performance;
    const points = bucketPerformance(days);
    const labelEvery = Math.max(1, Math.ceil((days.length - 1) / (SPARSE_LABELS - 1)));
    const xLabels = days
        .filter((_, i) => i % labelEvery === 0 || i === days.length - 1)
        .map((p) => dayLabel(p.date));
    const txTone = {
        SALE: { tone: 'green', icon: ShoppingCart },
        PURCHASE: { tone: 'blue', icon: ShoppingCart },
        EXPENSE: { tone: 'violet', icon: Wallet },
    };
    const txText = (tx) => tx.type === 'SALE'
        ? t.saleTo(tx.description)
        : tx.type === 'PURCHASE'
            ? t.purchaseFrom(tx.description)
            : tx.description;
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4", children: [_jsx(KpiCard, { label: t.kpi.sales, tone: "green", icon: TrendingUp, kpi: data.kpis.sales, upIsGood: true, vsLabel: true }), _jsx(KpiCard, { label: t.kpi.purchases, tone: "blue", icon: ShoppingCart, kpi: data.kpis.purchases, upIsGood: true }), _jsx(KpiCard, { label: t.kpi.grossProfit, tone: "violet", icon: Layers, kpi: data.kpis.grossProfit, upIsGood: true }), _jsx(KpiCard, { label: t.kpi.expenses, tone: "orange", icon: Wallet, kpi: data.kpis.expenses, upIsGood: false })] }), _jsxs("div", { className: "grid gap-4 xl:grid-cols-3", children: [_jsxs(Card, { className: "p-5 xl:col-span-2", children: [_jsx(CardTitle, { title: t.performance, aside: _jsxs("div", { className: "flex items-center gap-4 text-sm text-slate-600", children: [_jsxs("span", { className: "flex items-center gap-1.5", children: [_jsx("span", { className: "h-2.5 w-2.5 rounded-full", style: { background: SALES_COLOR } }), t.seriesSales] }), _jsxs("span", { className: "flex items-center gap-1.5", children: [_jsx("span", { className: "h-2.5 w-2.5 rounded-full", style: { background: PURCHASES_COLOR } }), t.seriesPurchases] })] }) }), _jsx("div", { className: "mt-3", children: _jsx(PerformanceChart, { label: t.chartLabel, xLabels: xLabels, series: [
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
                                    ] }) })] }), quickActions] }), _jsxs("div", { className: "grid gap-4 md:grid-cols-2 xl:grid-cols-3", children: [_jsxs(Card, { className: "p-5", children: [_jsxs("div", { className: "flex items-center gap-4", children: [_jsx(Tile, { tone: "blue", icon: Wallet }), _jsxs("div", { className: "min-w-0", children: [_jsx("h2", { className: "text-lg font-bold text-slate-900", children: t.cashBank }), _jsx("p", { className: "truncate text-2xl font-bold text-slate-900", children: formatRwf(data.cash.total) })] })] }), _jsx("dl", { className: "mt-5 space-y-3 text-sm", children: [
                                    { label: t.cashOnHand, value: data.cash.cashOnHand },
                                    { label: t.bankAccounts, value: data.cash.bank },
                                ].map(({ label, value }) => (_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsxs("dt", { className: "flex items-center gap-3 text-slate-700", children: [_jsx("span", { className: "inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600", children: _jsx(Landmark, { className: "h-4 w-4", "aria-hidden": true }) }), label] }), _jsx("dd", { className: "font-semibold text-slate-900", children: formatRwf(value) })] }, label))) })] }), _jsxs(Card, { className: "p-5", children: [_jsx(CardTitle, { icon: _jsx(Tile, { tone: "blue", icon: Boxes }), title: t.inventory }), _jsxs("dl", { className: "mt-4 divide-y divide-slate-100 text-sm", children: [_jsxs("div", { className: "flex items-center justify-between py-2.5", children: [_jsx("dt", { className: "text-slate-700", children: t.totalItems }), _jsx("dd", { className: "font-semibold text-slate-900", children: data.inventory.totalItems.toLocaleString('en-US') })] }), _jsxs("div", { className: "flex items-center justify-between py-2.5", children: [_jsxs("dt", { className: "flex items-center gap-2.5 text-slate-700", children: [_jsx(CircleAlert, { className: "h-4 w-4 text-amber-500", "aria-hidden": true }), t.lowStock] }), _jsx("dd", { className: "rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-600", children: data.inventory.lowStock })] }), _jsxs("div", { className: "flex items-center justify-between py-2.5", children: [_jsxs("dt", { className: "flex items-center gap-2.5 text-slate-700", children: [_jsx(PackageX, { className: "h-4 w-4 text-pink-500", "aria-hidden": true }), t.outOfStock] }), _jsx("dd", { className: "rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-600", children: data.inventory.outOfStock })] }), _jsxs("div", { className: "flex items-center justify-between py-2.5", children: [_jsxs("dt", { className: "flex items-center gap-2.5 text-slate-700", children: [_jsx(Package, { className: "h-4 w-4 text-teal-500", "aria-hidden": true }), t.stockValue] }), _jsx("dd", { className: "font-semibold text-slate-900", children: formatRwf(data.inventory.stockValue) })] })] })] }), _jsxs(Card, { className: "p-5 md:col-span-2 xl:col-span-1", children: [_jsx(CardTitle, { icon: _jsx(FileText, { className: "h-5 w-5 text-brand-600", "aria-hidden": true }), title: t.recent, aside: _jsx("button", { type: "button", onClick: () => toast.info(t.actionSoon(t.transactionsSoon)), className: "text-sm font-semibold text-brand-600 hover:underline", children: t.viewAll }) }), data.recentTransactions.length === 0 ? (_jsx("p", { className: "py-6 text-center text-sm text-slate-500", children: t.noTransactions })) : (_jsx("ul", { className: "mt-3 divide-y divide-slate-100", children: data.recentTransactions.slice(0, 3).map((tx) => {
                                    const { tone, icon: Icon } = txTone[tx.type];
                                    const income = tx.type === 'SALE';
                                    return (_jsxs("li", { className: "flex items-center gap-3 py-2.5", children: [_jsx("span", { className: clsx('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full', tileTone[tone]), children: _jsx(Icon, { className: "h-5 w-5", "aria-hidden": true }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsxs("p", { className: "text-sm leading-snug text-slate-800", children: [_jsx("span", { className: "font-semibold text-slate-900", children: tx.reference }), ` – ${txText(tx)}`] }), _jsx("p", { className: "text-xs text-slate-500", children: kigaliStamp.format(new Date(tx.at)) })] }), _jsx("p", { className: clsx('shrink-0 text-sm font-semibold', income ? 'text-emerald-600' : 'text-red-600'), children: `${income ? '+' : '-'} ${formatRwf(tx.amount)}` })] }, tx.id));
                                }) }))] })] })] }));
}
//# sourceMappingURL=DashboardPage.js.map