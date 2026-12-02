import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { zodResolver } from '@hookform/resolvers/zod';
import clsx from 'clsx';
import { ClipboardEdit, Info, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { ADJUSTMENT_SAR_TYPES, Decimal, PERMISSIONS, STOCK_READ_PERMISSIONS, createStockAdjustmentSchema, stockDirection, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useCreateAdjustment, useItemBalance, useStockAdjustments, useWarehouses } from './api.js';
import { formatAmount, formatDateTime, formatQty, useStockTypeNames } from './format.js';
import { ItemSearchPicker, Pager, SyncBadge } from './parts.js';
import { MovementDrawer } from './StockMovementsPage.js';
const t = en.inventory.adjustments;
const PAGE_SIZE = 10;
/** Inventory > Adjustments (CMSR-44): adjust in (06), adjust out (16) or discard (15) with a reason; history below. */
export function AdjustmentsPage() {
    const { activeBranchId } = useAuth();
    const canAdjust = usePermission(PERMISSIONS.STOCK_ADJUST);
    const [openMovement, setOpenMovement] = useState(null);
    const [formOpen, setFormOpen] = useState(false);
    const [formSeq, setFormSeq] = useState(0);
    const openForm = () => {
        setFormSeq((seq) => seq + 1);
        setFormOpen(true);
    };
    return (_jsx(Can, { permission: STOCK_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(ClipboardEdit, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canAdjust &&
                        activeBranchId && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: openForm, children: t.newAdjustment })) }), !activeBranchId ? (_jsx(EmptyState, { message: en.inventory.common.noBranch })) : (_jsxs(_Fragment, { children: [!canAdjust && _jsx("p", { className: "text-sm text-slate-500", children: t.readOnly }), _jsx(AdjustmentHistory, { onOpen: setOpenMovement })] })), canAdjust && activeBranchId && (_jsx(Drawer, { open: formOpen, onClose: () => setFormOpen(false), title: t.newAdjustment, className: "max-w-2xl", children: _jsx(AdjustmentForm, { onCancel: () => setFormOpen(false), onPosted: () => setFormOpen(false) }, `${activeBranchId}:${formSeq}`) })), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", en.inventory.common.deviceHint] }), _jsx(MovementDrawer, { id: openMovement, onClose: () => setOpenMovement(null) })] }) }));
}
function AdjustmentForm({ onCancel, onPosted }) {
    const toast = useToast();
    const confirm = useConfirm();
    const create = useCreateAdjustment();
    const warehouses = useWarehouses();
    const typeName = useStockTypeNames();
    const [picked, setPicked] = useState({});
    const form = useForm({
        resolver: zodResolver(createStockAdjustmentSchema),
        defaultValues: { sarTyCd: '16', warehouseId: '', reason: '', lines: [] },
    });
    const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
    const sarTyCd = useWatch({ control: form.control, name: 'sarTyCd' });
    const warehouseId = useWatch({ control: form.control, name: 'warehouseId' }) || undefined;
    const lines = useWatch({ control: form.control, name: 'lines' });
    const outgoing = stockDirection(sarTyCd) === 'OUT';
    useEffect(() => {
        const fallback = warehouses.data?.find((row) => row.isDefault)?.id;
        if (fallback && !form.getValues('warehouseId'))
            form.setValue('warehouseId', fallback);
    }, [warehouses.data, form]);
    const addItem = (item) => {
        setPicked((current) => ({ ...current, [item.id]: item }));
        append({ itemId: item.id, qty: '' });
    };
    const submit = form.handleSubmit(async (values) => {
        const ok = await confirm({
            title: t.confirmTitle,
            message: t.confirmText(values.lines.length, typeName(values.sarTyCd)),
            confirmLabel: t.confirmButton,
            danger: outgoing,
        });
        if (!ok)
            return;
        try {
            const saved = await create.mutateAsync(values);
            toast.success(t.posted(saved.sarNo));
            onPosted();
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    });
    const errors = form.formState.errors;
    return (_jsxs("form", { onSubmit: (event) => void submit(event), className: "space-y-5 p-5", noValidate: true, children: [_jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: t.type, required: true, hint: t.typeHint, error: errors.sarTyCd?.message, children: _jsx(Controller, { control: form.control, name: "sarTyCd", render: ({ field }) => (_jsx(SearchSelect, { "aria-label": t.type, value: field.value, onChange: field.onChange, options: ADJUSTMENT_SAR_TYPES.map((cd) => ({
                                    value: cd,
                                    label: typeName(cd),
                                })) })) }) }), _jsx(Field, { label: en.inventory.common.warehouse, required: true, error: errors.warehouseId?.message, children: _jsx(Controller, { control: form.control, name: "warehouseId", render: ({ field }) => (_jsx(SearchSelect, { "aria-label": en.inventory.common.warehouse, value: field.value ?? '', onChange: field.onChange, options: (warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name })) })) }) }), _jsx(Field, { label: en.inventory.common.reason, required: true, hint: t.reasonHint, error: errors.reason?.message, className: "sm:col-span-2", children: _jsx("input", { className: "field-input", placeholder: t.reasonPlaceholder, maxLength: 400, ...form.register('reason') }) })] }), _jsxs("div", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold text-slate-900", children: t.lines }), _jsx(ItemSearchPicker, { onPick: addItem, exclude: lines.map((line) => line.itemId) }), errors.lines?.message && _jsx("p", { className: "text-xs text-red-600", children: errors.lines.message }), fields.length === 0 ? (_jsx("p", { className: "rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500", children: t.addItemHint })) : (_jsx("div", { className: "overflow-x-auto rounded-lg border border-slate-100", children: _jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "px-3 py-2", children: en.inventory.common.item }), _jsx("th", { className: "px-3 py-2 text-right", children: t.current }), _jsx("th", { className: "w-32 px-3 py-2", children: en.inventory.common.qty }), _jsx("th", { className: "px-3 py-2 text-right", children: t.resulting }), _jsx("th", { className: "w-12 px-3 py-2" })] }) }), _jsx("tbody", { children: fields.map((field, index) => (_jsx(AdjustmentLine, { item: picked[field.itemId], warehouseId: warehouseId, outgoing: outgoing, qty: lines[index]?.qty ?? '', error: errors.lines?.[index]?.qty?.message, register: form.register(`lines.${index}.qty`), onRemove: () => remove(index) }, field.id))) })] }) }))] }), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", type: "button", onClick: onCancel, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: create.isPending || fields.length === 0, children: create.isPending ? t.posting : t.submit })] })] }));
}
function AdjustmentLine({ item, warehouseId, outgoing, qty, error, register, onRemove, }) {
    const balance = useItemBalance(item, warehouseId);
    const current = balance.data?.qty ?? (balance.isSuccess ? '0.000' : null);
    let resulting = null;
    if (current !== null && /^\d+(\.\d{1,3})?$/.test(qty.trim())) {
        const change = new Decimal(qty.trim());
        resulting = (outgoing ? new Decimal(current).minus(change) : new Decimal(current).plus(change)).toFixed(3);
    }
    const negative = resulting?.startsWith('-') ?? false;
    return (_jsxs("tr", { className: "border-t border-slate-100 align-top", children: [_jsxs("td", { className: "max-w-[260px] px-3 py-2", children: [_jsx("span", { className: "block truncate font-medium text-slate-900", children: item.name }), _jsx("span", { className: "block font-mono text-xs text-slate-500", children: item.itemCd })] }), _jsxs("td", { className: "whitespace-nowrap px-3 py-2 text-right font-mono", children: [current === null ? '…' : formatQty(current), ' ', _jsx("span", { className: "text-xs text-slate-500", children: item.qtyUnitCd })] }), _jsxs("td", { className: "px-3 py-2", children: [_jsx("input", { className: clsx('field-input text-right font-mono', error && 'border-red-400'), inputMode: "decimal", "aria-label": `${en.inventory.common.qty}: ${item.name}`, ...register }), error && _jsx("span", { className: "mt-1 block text-xs text-red-600", children: error })] }), _jsxs("td", { className: clsx('whitespace-nowrap px-3 py-2 text-right font-mono font-semibold', negative ? 'text-red-600' : 'text-slate-900'), children: [resulting === null ? '—' : formatQty(resulting), negative && _jsx("span", { className: "block text-xs font-normal", children: t.wouldBeNegative })] }), _jsx("td", { className: "px-3 py-2", children: _jsx("button", { type: "button", "aria-label": t.remove(item.name), title: t.remove(item.name), onClick: onRemove, className: "rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600", children: _jsx(Trash2, { className: "h-4 w-4" }) }) })] }));
}
function AdjustmentHistory({ onOpen }) {
    const [type, setType] = useState('');
    const [page, setPage] = useState(1);
    const typeName = useStockTypeNames();
    useEffect(() => setPage(1), [type]);
    const history = useStockAdjustments({ type: type || undefined, page, pageSize: PAGE_SIZE });
    const c = t.columns;
    return (_jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4", children: [_jsx("h2", { className: "text-base font-semibold text-slate-900", children: t.history }), _jsx(SearchSelect, { className: "w-56", "aria-label": c.type, value: type, onChange: setType, options: [
                            { value: '', label: t.allTypes },
                            ...ADJUSTMENT_SAR_TYPES.map((cd) => ({ value: cd, label: typeName(cd) })),
                        ] })] }), _jsxs("div", { className: "p-2", children: [history.isLoading && _jsx(LoadingState, {}), history.isError && (_jsx(ErrorState, { message: history.error.message, onRetry: () => void history.refetch() })), history.data?.data.length === 0 && _jsx(EmptyState, { message: t.emptyHistory }), history.data && history.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', history.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[900px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: c.sarNo }), _jsx("th", { className: "px-4 py-3", children: c.date }), _jsx("th", { className: "px-4 py-3", children: c.type }), _jsx("th", { className: "px-4 py-3", children: c.items }), _jsx("th", { className: "px-4 py-3", children: c.reason }), _jsx("th", { className: "px-4 py-3", children: c.by }), _jsx("th", { className: "px-4 py-3 text-right", children: c.total }), _jsx("th", { className: "rounded-r-lg px-4 py-3", children: c.rra })] }) }), _jsx("tbody", { children: history.data.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsx("td", { className: "px-4 py-3", children: _jsx("button", { type: "button", className: "font-mono font-semibold text-brand-700 hover:underline", "aria-label": en.inventory.movements.open(row.sarNo), onClick: () => onOpen(row.movementId), children: row.sarNo }) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-slate-600", children: formatDateTime(row.createdAt) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3", children: _jsx(Badge, { tone: row.sarTyCd === '06' ? 'green' : row.sarTyCd === '15' ? 'red' : 'amber', children: typeName(row.sarTyCd) }) }), _jsx("td", { className: "max-w-[240px] px-4 py-3", children: row.lines.map((line) => (_jsxs("span", { className: "block truncate", children: [line.name, ' ', _jsxs("span", { className: "font-mono text-xs text-slate-500", children: ["\u00D7 ", formatQty(line.qty)] })] }, line.itemId))) }), _jsx("td", { className: "max-w-[220px] px-4 py-3 text-slate-700", children: _jsx("span", { className: "line-clamp-2", children: row.reason }) }), _jsx("td", { className: "px-4 py-3 text-slate-600", children: row.createdByName ?? '—' }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-right font-mono", children: formatAmount(row.totAmt) }), _jsx("td", { className: "px-4 py-3", children: _jsx(SyncBadge, { status: row.syncStatus }) })] }, row.id))) })] }) }))] }), _jsx(Pager, { page: page, pageSize: PAGE_SIZE, total: history.data?.total ?? 0, onPage: setPage })] }));
}
//# sourceMappingURL=AdjustmentsPage.js.map