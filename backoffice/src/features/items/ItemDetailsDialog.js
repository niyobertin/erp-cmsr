import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { Check, Copy, Lock, Pencil } from 'lucide-react';
import { useState } from 'react';
import { CODE_CLASSES, PRICE_LEVELS } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useRraCodes } from '../rra/api.js';
import { useItemClass, useItemStock } from './api.js';
import { formatAmount } from './format.js';
const t = en.items;
const SYNC_TONES = { PENDING: 'amber', SENT: 'green', FAILED: 'red' };
/** "NT · Net": the RRA code with its name from the synced list (the code alone while loading). */
function useCodeLabel(cls, cd) {
    const codes = useRraCodes(cls, true);
    const name = codes.data?.find((code) => code.cd === cd)?.name;
    return name ? `${cd} · ${name}` : cd;
}
function Section({ title, children }) {
    return (_jsxs("section", { className: "space-y-3", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: title }), _jsx("dl", { className: "grid gap-x-6 gap-y-3 sm:grid-cols-3", children: children })] }));
}
const yesNo = (value) => (value ? en.common.yes : en.common.no);
const money = (value) => (value === null ? null : formatAmount(value));
/** Read-only view of one item (CMSR-34): every RRA attribute, prices, flags and stock per branch. */
export function ItemDetailsDialog({ open, item, canManage, onClose, onEdit, }) {
    const toast = useToast();
    const [copied, setCopied] = useState(false);
    const itemClass = useItemClass(item.itemClsCd);
    const stock = useItemStock(item.id);
    const origin = useCodeLabel(CODE_CLASSES.COUNTRY, item.originCountry);
    const pkgUnit = useCodeLabel(CODE_CLASSES.PACKAGING_UNIT, item.pkgUnitCd);
    const qtyUnit = useCodeLabel(CODE_CLASSES.QUANTITY_UNIT, item.qtyUnitCd);
    const taxType = useCodeLabel(CODE_CLASSES.TAX_TYPE, item.taxTyCd);
    const isService = item.itemTyCd === 'SERVICE';
    const copyCode = async () => {
        await navigator.clipboard.writeText(item.itemCd);
        setCopied(true);
        toast.success(t.fields.copied);
        setTimeout(() => setCopied(false), 1500);
    };
    return (_jsx(Drawer, { open: open, onClose: onClose, title: t.details.title, className: "max-w-2xl", children: _jsxs("div", { className: "space-y-6 p-5", children: [_jsxs("div", { className: "flex flex-wrap items-start justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3", children: [_jsxs("div", { className: "min-w-0", children: [_jsxs("span", { className: "flex items-center gap-2", children: [_jsx("code", { className: "text-lg font-semibold text-slate-900", children: item.itemCd }), _jsx("button", { type: "button", onClick: () => void copyCode(), "aria-label": t.fields.copy, title: t.fields.copy, className: "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-brand-600", children: copied ? (_jsx(Check, { className: "h-4 w-4", "aria-hidden": true })) : (_jsx(Copy, { className: "h-4 w-4", "aria-hidden": true })) })] }), _jsx("span", { className: "mt-0.5 block truncate text-base font-medium text-slate-800", children: item.name }), item.standardName && (_jsx("span", { className: "block truncate text-sm text-slate-500", children: item.standardName }))] }), _jsxs("span", { className: "flex flex-wrap gap-1.5", children: [_jsx(Badge, { tone: item.active ? 'green' : 'slate', children: item.active ? t.statuses.active : t.statuses.inactive }), _jsx("span", { title: item.syncStatus === 'FAILED' && item.syncError
                                        ? t.syncFailedHint(item.syncError)
                                        : t.syncHint[item.syncStatus], className: "inline-flex", children: _jsxs(Badge, { tone: SYNC_TONES[item.syncStatus], children: [t.columns.rra, ": ", t.sync[item.syncStatus]] }) })] }), item.locked && (_jsxs("p", { className: "flex w-full items-start gap-2 text-xs text-amber-800", children: [_jsx(Lock, { className: "mt-0.5 h-3.5 w-3.5 shrink-0", "aria-hidden": true }), " ", t.lockedNote] }))] }), _jsxs(Section, { title: t.sections.rra, children: [_jsx("div", { className: "sm:col-span-3", children: _jsx(Detail, { label: t.fields.itemClass, value: itemClass.data ? `${item.itemClsCd} · ${itemClass.data.name}` : item.itemClsCd }) }), _jsx(Detail, { label: t.fields.type, value: t.types[item.itemTyCd] }), _jsx(Detail, { label: t.fields.origin, value: origin }), _jsx(Detail, { label: t.fields.taxType, value: taxType }), _jsx(Detail, { label: t.fields.pkgUnit, value: pkgUnit }), _jsx(Detail, { label: t.fields.qtyUnit, value: qtyUnit })] }), _jsxs(Section, { title: t.sections.prices, children: [_jsx(Detail, { label: t.fields.defaultPrice, value: money(item.defaultPrice), mono: true }), PRICE_LEVELS.map((field, index) => (_jsx(Detail, { label: t.fields.priceLevel(index + 1), value: money(item[field]), mono: true }, field)))] }), _jsxs(Section, { title: isService ? t.sections.other : t.sections.stock, children: [!isService && (_jsxs(_Fragment, { children: [_jsx(Detail, { label: t.fields.barcode, value: item.barcode, mono: true }), _jsx(Detail, { label: t.fields.batchNo, value: item.batchNo, mono: true }), _jsx(Detail, { label: t.fields.safetyQty, value: item.safetyQty, mono: true }), _jsx(Detail, { label: t.fields.trackExpiry, value: yesNo(item.trackExpiry) })] })), _jsx(Detail, { label: t.fields.insurance, value: yesNo(item.insuranceApplicable) }), _jsx(Detail, { label: t.details.created, value: new Date(item.createdAt).toLocaleString() }), _jsx(Detail, { label: t.details.updated, value: new Date(item.updatedAt).toLocaleString() })] }), !isService && (_jsxs("section", { className: "space-y-2", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.details.stock }), stock.isLoading && _jsx("p", { className: "text-sm text-slate-500", children: en.common.loading }), stock.isError && _jsx("p", { className: "text-sm text-red-600", children: stock.error.message }), stock.data?.length === 0 && (_jsx("p", { className: "text-sm text-slate-500", children: t.details.noStock })), stock.data && stock.data.length > 0 && (_jsx("table", { className: "w-full text-left text-sm", children: _jsx("tbody", { children: stock.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsxs("td", { className: "py-2", children: [row.bhfId, " \u00B7 ", row.branchName] }), _jsx("td", { className: "py-2 text-right font-mono", children: row.quantity })] }, row.branchId))) }) }))] })), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: en.common.dismiss }), canManage && (_jsx(Button, { icon: _jsx(Pencil, { className: "h-4 w-4" }), onClick: onEdit, children: t.actions.edit }))] })] }) }));
}
//# sourceMappingURL=ItemDetailsDialog.js.map