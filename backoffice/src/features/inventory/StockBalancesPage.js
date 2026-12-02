import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Download, Info, Search, Warehouse } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CODE_CLASSES, STOCK_READ_PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useAuth } from '../auth/useAuth.js';
import { fetchBalances, useStockBalances, useWarehouses } from './api.js';
import { downloadCsv, toCsv } from './csv.js';
import { formatQty, useCodeNames } from './format.js';
import { Pager } from './parts.js';
const t = en.inventory.balances;
const PAGE_SIZE = 25;
/** Inventory > Stock balances (CMSR-43): live ledger balances with search, warehouse filter and CSV export. */
export function StockBalancesPage() {
    const { activeBranchId } = useAuth();
    const toast = useToast();
    const [search, setSearch] = useState('');
    const [warehouseId, setWarehouseId] = useState('');
    const [lowOnly, setLowOnly] = useState(false);
    const [page, setPage] = useState(1);
    const [exporting, setExporting] = useState(false);
    const q = useDebouncedValue(search.trim(), 300);
    const warehouses = useWarehouses();
    const unitName = useCodeNames(CODE_CLASSES.QUANTITY_UNIT);
    useEffect(() => setPage(1), [q, warehouseId, lowOnly]);
    const filter = { q: q || undefined, warehouseId: warehouseId || undefined, lowOnly };
    const balances = useStockBalances({ ...filter, page, pageSize: PAGE_SIZE });
    const filtered = Boolean(q || warehouseId || lowOnly);
    const multiWarehouse = (warehouses.data?.length ?? 0) > 1;
    const exportCsv = async () => {
        setExporting(true);
        try {
            const rows = [];
            for (let next = 1;; next += 1) {
                const chunk = await fetchBalances({ ...filter, page: next, pageSize: 100 });
                for (const row of chunk.data) {
                    rows.push([row.itemCd, row.name, row.warehouseName, row.qty, row.qtyUnitCd, row.safetyQty ?? '', row.low ? 'Yes' : 'No']);
                }
                if (next * 100 >= chunk.total)
                    break;
            }
            const date = new Date().toISOString().slice(0, 10);
            downloadCsv(`stock-balances-${date}.csv`, toCsv([t.csvHeader, ...rows]));
            toast.success(t.exported(rows.length));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
        finally {
            setExporting(false);
        }
    };
    return (_jsx(Can, { permission: STOCK_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Warehouse, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: _jsx(Button, { size: "lg", variant: "secondary", icon: _jsx(Download, { className: "h-5 w-5" }), disabled: exporting || !balances.data?.total, onClick: () => void exportCsv(), children: exporting ? t.exporting : t.exportCsv }) }), !activeBranchId ? (_jsx(EmptyState, { message: en.inventory.common.noBranch })) : (_jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-3 border-b border-slate-100 p-4", children: [_jsxs("label", { className: "relative min-w-[240px] flex-1", children: [_jsx("span", { className: "sr-only", children: t.search }), _jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", placeholder: t.search, value: search, onChange: (event) => setSearch(event.target.value) })] }), _jsx(SearchSelect, { className: "w-56", "aria-label": en.inventory.common.warehouse, value: warehouseId, onChange: setWarehouseId, options: [{ value: '', label: en.inventory.common.allWarehouses }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))] }), _jsxs("label", { className: "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700", children: [_jsx("input", { type: "checkbox", className: "h-4 w-4 accent-brand-600", checked: lowOnly, onChange: (event) => setLowOnly(event.target.checked) }), t.lowOnly] })] }), _jsxs("div", { className: "p-2", children: [balances.isLoading && _jsx(LoadingState, {}), balances.isError && _jsx(ErrorState, { message: balances.error.message, onRetry: () => void balances.refetch() }), balances.data?.data.length === 0 && _jsx(EmptyState, { message: filtered ? t.emptyFiltered : t.empty }), balances.data && balances.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', balances.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[820px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: t.columns.itemCd }), _jsx("th", { className: "px-4 py-3", children: t.columns.name }), multiWarehouse && _jsx("th", { className: "px-4 py-3", children: t.columns.warehouse }), _jsx("th", { className: "px-4 py-3 text-right", children: t.columns.qty }), _jsx("th", { className: "px-4 py-3", children: t.columns.unit }), _jsx("th", { className: "px-4 py-3 text-right", children: t.columns.safety }), _jsx("th", { className: "rounded-r-lg px-4 py-3", children: t.columns.status })] }) }), _jsx("tbody", { children: balances.data.data.map((row) => {
                                                    const negative = row.qty.startsWith('-');
                                                    return (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', (row.low || negative) && 'bg-amber-50/60'), children: [_jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700", children: row.itemCd }), _jsx("td", { className: "max-w-[300px] truncate px-4 py-3 font-medium text-slate-900", children: row.name }), multiWarehouse && _jsx("td", { className: "px-4 py-3", children: row.warehouseName }), _jsx("td", { className: clsx('whitespace-nowrap px-4 py-3 text-right font-mono font-semibold', negative ? 'text-red-600' : row.low ? 'text-amber-700' : 'text-slate-900'), children: formatQty(row.qty) }), _jsx("td", { className: "px-4 py-3 text-slate-600", title: unitName(row.qtyUnitCd), children: row.qtyUnitCd }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-right font-mono text-slate-600", children: row.safetyQty ? formatQty(row.safetyQty) : '—' }), _jsx("td", { className: "px-4 py-3", children: negative ? _jsx(Badge, { tone: "red", children: t.negative }) : row.low ? _jsx(Badge, { tone: "amber", children: t.low }) : null })] }, `${row.itemId}:${row.warehouseId}`));
                                                }) })] }) }))] }), _jsx(Pager, { page: page, pageSize: PAGE_SIZE, total: balances.data?.total ?? 0, onPage: setPage })] })), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", en.inventory.common.deviceHint] })] }) }));
}
//# sourceMappingURL=StockBalancesPage.js.map