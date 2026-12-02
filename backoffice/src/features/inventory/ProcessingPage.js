import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Factory, Info, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Decimal, PERMISSIONS, STOCK_READ_PERMISSIONS, bomUnitCost, createStockProcessingSchema, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useBom, useCreateProcessing, useItemBalance, useStockMovements, useWarehouses, } from './api.js';
import { formatAmount, formatDateTime, formatQty, useStockTypeNames } from './format.js';
import { ItemSearchPicker, SyncBadge } from './parts.js';
import { MovementDrawer } from './StockMovementsPage.js';
const t = en.inventory.processing;
/** Inventory > Processing (CMSR-44): produce a finished item from its bill of materials. */
export function ProcessingPage() {
    const { activeBranchId } = useAuth();
    const canAdjust = usePermission(PERMISSIONS.STOCK_ADJUST);
    const [openMovement, setOpenMovement] = useState(null);
    const [formOpen, setFormOpen] = useState(false);
    const [formSeq, setFormSeq] = useState(0);
    const openForm = () => {
        setFormSeq((seq) => seq + 1);
        setFormOpen(true);
    };
    return (_jsx(Can, { permission: STOCK_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Factory, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canAdjust &&
                        activeBranchId && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: openForm, children: t.newRun })) }), !activeBranchId ? (_jsx(EmptyState, { message: en.inventory.common.noBranch })) : (_jsxs(_Fragment, { children: [!canAdjust && _jsx("p", { className: "text-sm text-slate-500", children: t.readOnly }), _jsx(RecentProcessing, { onOpen: setOpenMovement })] })), canAdjust && activeBranchId && (_jsx(Drawer, { open: formOpen, onClose: () => setFormOpen(false), title: t.newRun, className: "max-w-2xl", children: _jsx(ProcessingForm, { onCancel: () => setFormOpen(false), onPosted: () => setFormOpen(false) }, `${activeBranchId}:${formSeq}`) })), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", en.inventory.common.deviceHint] }), _jsx(MovementDrawer, { id: openMovement, onClose: () => setOpenMovement(null) })] }) }));
}
function ProcessingForm({ onCancel, onPosted }) {
    const toast = useToast();
    const confirm = useConfirm();
    const create = useCreateProcessing();
    const warehouses = useWarehouses();
    const [parent, setParent] = useState(null);
    const [qty, setQty] = useState('1');
    const [warehouseId, setWarehouseId] = useState('');
    const [reason, setReason] = useState('');
    const [errors, setErrors] = useState({});
    const bom = useBom(parent?.id ?? null);
    const warehouse = warehouseId || warehouses.data?.find((row) => row.isDefault)?.id || '';
    const [shortItems, setShortItems] = useState({});
    const validQty = /^\d{1,10}(\.\d{1,3})?$/.test(qty.trim()) && /[1-9]/.test(qty);
    const runs = validQty ? new Decimal(qty.trim()) : null;
    const components = parent && bom.data ? bom.data.components : [];
    const anyShort = Object.values(shortItems).some(Boolean);
    const unitCost = bom.data
        ? bomUnitCost(bom.data.components.map((line) => ({ qty: line.qty, costPrice: line.costPrice })))
        : null;
    const pick = (item) => {
        setParent(item);
        setShortItems({});
        setErrors({});
    };
    const submit = async () => {
        const parsed = createStockProcessingSchema.safeParse({
            parentItemId: parent?.id ?? '',
            qty,
            warehouseId: warehouse,
            reason,
        });
        if (!parsed.success) {
            setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
            return;
        }
        setErrors({});
        const ok = await confirm({
            title: t.confirmTitle,
            message: t.confirmText(formatQty(parsed.data.qty), parent.name),
            confirmLabel: t.confirmButton,
            danger: false,
        });
        if (!ok)
            return;
        try {
            const result = await create.mutateAsync(parsed.data);
            toast.success(t.posted(result.consumed.sarNo, result.produced.sarNo));
            onPosted();
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsxs("div", { className: "space-y-5 p-5", children: [_jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: t.parent, required: true, error: errors.parentItemId, className: "sm:col-span-2", children: parent ? (_jsxs("span", { className: "flex items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm", children: [_jsxs("span", { className: "truncate", children: [_jsx("span", { className: "font-medium text-slate-900", children: parent.name }), ' ', _jsx("span", { className: "font-mono text-xs text-slate-500", children: parent.itemCd })] }), _jsx("button", { type: "button", "aria-label": en.inventory.movements.clearItem, onClick: () => setParent(null), className: "rounded p-0.5 text-slate-500 hover:bg-white", children: _jsx(X, { className: "h-4 w-4" }) })] })) : (_jsx(ItemSearchPicker, { placeholder: t.parentPlaceholder, onPick: pick })) }), _jsx(Field, { label: t.qty, required: true, error: errors.qty, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "decimal", value: qty, onChange: (event) => setQty(event.target.value) }) }), _jsx(Field, { label: en.inventory.common.warehouse, required: true, error: errors.warehouseId, children: _jsx(SearchSelect, { "aria-label": en.inventory.common.warehouse, value: warehouse, onChange: setWarehouseId, options: (warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name })) }) }), _jsx(Field, { label: t.reasonOptional, error: errors.reason, className: "sm:col-span-2", children: _jsx("input", { className: "field-input", maxLength: 400, value: reason, onChange: (event) => setReason(event.target.value) }) })] }), parent && (_jsxs("section", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-slate-900", children: t.preview }), bom.isLoading && _jsx(LoadingState, {}), bom.isError && (_jsx(ErrorState, { message: bom.error.message, onRetry: () => void bom.refetch() })), bom.data && components.length === 0 && (_jsx("p", { className: "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800", children: t.noBom })), components.length > 0 && (_jsx("div", { className: "overflow-x-auto rounded-lg border border-slate-100", children: _jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "px-3 py-2", children: t.component }), _jsx("th", { className: "px-3 py-2 text-right", children: t.perUnit }), _jsx("th", { className: "px-3 py-2 text-right", children: t.needed }), _jsx("th", { className: "px-3 py-2 text-right", children: t.available })] }) }), _jsx("tbody", { children: components.map((line) => (_jsx(ComponentRow, { line: line, runs: runs, warehouseId: warehouse || undefined, onShort: (short) => setShortItems((current) => current[line.componentItemId] === short
                                            ? current
                                            : { ...current, [line.componentItemId]: short }) }, line.componentItemId))) })] }) })), components.length > 0 && unitCost && (_jsxs("dl", { className: "flex flex-wrap gap-6 text-sm", children: [_jsxs("div", { children: [_jsx("dt", { className: "text-xs uppercase tracking-wide text-slate-500", children: t.unitCost }), _jsx("dd", { className: "font-mono font-semibold", children: formatAmount(unitCost.toFixed(2)) })] }), runs && (_jsxs("div", { children: [_jsx("dt", { className: "text-xs uppercase tracking-wide text-slate-500", children: t.producedValue }), _jsx("dd", { className: "font-mono font-semibold", children: formatAmount(unitCost.times(runs).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)) })] }))] })), anyShort && (_jsx("p", { className: "rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700", children: t.shortWarning }))] })), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", type: "button", onClick: onCancel, children: en.common.cancel }), _jsx(Button, { disabled: create.isPending || !parent || components.length === 0 || anyShort, onClick: () => void submit(), children: create.isPending ? t.posting : t.submit })] })] }));
}
function ComponentRow({ line, runs, warehouseId, onShort, }) {
    const balance = useItemBalance({ id: line.componentItemId, itemCd: line.itemCd }, warehouseId);
    const available = balance.data?.qty ?? (balance.isSuccess ? '0.000' : null);
    const needed = runs
        ? new Decimal(line.qty).times(runs).toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
        : null;
    const short = Boolean(needed && available !== null && needed.greaterThan(available));
    // The parent keeps the same state object when nothing changed, so this never loops.
    useEffect(() => onShort(short), [short, onShort]);
    return (_jsxs("tr", { className: clsx('border-t border-slate-100', short && 'bg-red-50/60'), children: [_jsxs("td", { className: "max-w-[240px] px-3 py-2", children: [_jsx("span", { className: "block truncate font-medium", children: line.name }), _jsx("span", { className: "block font-mono text-xs text-slate-500", children: line.itemCd })] }), _jsxs("td", { className: "whitespace-nowrap px-3 py-2 text-right font-mono", children: [formatQty(line.qty), " ", _jsx("span", { className: "text-xs text-slate-500", children: line.qtyUnitCd })] }), _jsx("td", { className: "whitespace-nowrap px-3 py-2 text-right font-mono font-semibold", children: needed ? formatQty(needed.toFixed(3)) : '—' }), _jsxs("td", { className: clsx('whitespace-nowrap px-3 py-2 text-right font-mono', short ? 'font-semibold text-red-600' : 'text-slate-900'), children: [available === null ? '…' : formatQty(available), short && _jsx("span", { className: "block text-xs font-normal", children: t.short })] })] }));
}
function RecentProcessing({ onOpen }) {
    const typeName = useStockTypeNames();
    const recent = useStockMovements({ sourceType: 'PROCESSING', page: 1, pageSize: 10 });
    return (_jsxs(Card, { className: "overflow-hidden", children: [_jsx("h2", { className: "border-b border-slate-100 p-4 text-base font-semibold text-slate-900", children: t.recent }), _jsxs("div", { className: "p-2", children: [recent.isLoading && _jsx(LoadingState, {}), recent.isError && (_jsx(ErrorState, { message: recent.error.message, onRetry: () => void recent.refetch() })), recent.data?.data.length === 0 && _jsx(EmptyState, { message: t.emptyRecent }), recent.data && recent.data.data.length > 0 && (_jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.inventory.movements.columns.sarNo }), _jsx("th", { className: "px-4 py-3", children: en.inventory.movements.columns.date }), _jsx("th", { className: "px-4 py-3", children: en.inventory.movements.columns.type }), _jsx("th", { className: "px-4 py-3", children: en.inventory.common.reason }), _jsx("th", { className: "px-4 py-3 text-right", children: en.inventory.movements.columns.total }), _jsx("th", { className: "rounded-r-lg px-4 py-3", children: en.inventory.movements.columns.rra })] }) }), _jsx("tbody", { children: recent.data.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsx("td", { className: "px-4 py-3", children: _jsx("button", { type: "button", className: "font-mono font-semibold text-brand-700 hover:underline", "aria-label": en.inventory.movements.open(row.sarNo), onClick: () => onOpen(row.id), children: row.sarNo }) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-slate-600", children: formatDateTime(row.occurredAt) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3", children: _jsx("span", { title: `RRA code ${row.sarTyCd}`, children: typeName(row.sarTyCd) }) }), _jsx("td", { className: "max-w-[280px] truncate px-4 py-3 text-slate-700", children: row.remark }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-right font-mono", children: formatAmount(row.totAmt) }), _jsx("td", { className: "px-4 py-3", children: _jsx(SyncBadge, { status: row.syncStatus, error: row.syncError }) })] }, row.id))) })] }))] })] }));
}
//# sourceMappingURL=ProcessingPage.js.map