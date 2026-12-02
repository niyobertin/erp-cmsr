import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { CheckCircle2, Pencil, Plus, Power, PowerOff, Printer, Send, Star } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError, PERMISSIONS, PRINTER_READ_PERMISSIONS, createPrinterSchema, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { usePrinters, useCreatePrinter, useSetPrinterActive, useTestPrinter, useUpdatePrinter } from './api.js';
const t = en.printers;
const resolver = (values) => {
    const result = createPrinterSchema.safeParse({ ...values, port: Number(values.port), width: Number(values.width) });
    if (result.success)
        return { values, errors: {} };
    const errors = {};
    for (const issue of result.error.issues) {
        const key = issue.path[0];
        errors[key] ??= { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
};
const errorText = (caught) => caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;
/** Settings › Printers (CMSR-61): the network printers of the active branch. */
export function PrintersPage() {
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    const [showInactive, setShowInactive] = useState(false);
    const [editing, setEditing] = useState(null);
    const printers = usePrinters(showInactive);
    const setActive = useSetPrinterActive();
    const test = useTestPrinter();
    const toast = useToast();
    const open = (printer) => setEditing({ printer, seq: (editing?.seq ?? 0) + 1 });
    const toggleActive = async (printer) => {
        try {
            const saved = await setActive.mutateAsync({ id: printer.id, active: !printer.active });
            toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
        }
        catch (caught) {
            toast.error(errorText(caught));
        }
    };
    const sendTest = async (printer) => {
        try {
            const result = await test.mutateAsync(printer.id);
            toast.success(t.testSent(printer.name, result.bytes));
        }
        catch (caught) {
            toast.error(errorText(caught));
        }
    };
    return (_jsx(Can, { permission: PRINTER_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Printer, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canManage && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => open(null), children: t.add })) }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4", children: [_jsx("p", { className: "max-w-2xl text-sm text-slate-500", children: t.hint }), _jsxs("label", { className: "flex items-center gap-2 text-sm text-slate-600", children: [_jsx("input", { type: "checkbox", checked: showInactive, onChange: (event) => setShowInactive(event.target.checked) }), t.showInactive] })] }), _jsxs("div", { className: "p-3", children: [printers.isLoading && _jsx(LoadingState, {}), printers.isError && _jsx(ErrorState, { onRetry: () => void printers.refetch() }), printers.data?.length === 0 && _jsx(EmptyState, { message: t.empty }), printers.data && printers.data.length > 0 && (_jsx("ul", { className: "divide-y divide-slate-100", children: printers.data.map((printer) => (_jsx(PrinterRow, { printer: printer, canManage: canManage, testing: test.isPending && test.variables === printer.id, toggling: setActive.isPending && setActive.variables?.id === printer.id, onEdit: () => open(printer), onToggle: () => void toggleActive(printer), onTest: () => void sendTest(printer) }, printer.id))) }))] })] }), editing && (_jsx(PrinterDrawer, { open: true, printer: editing.printer, onClose: () => setEditing(null) }, editing.seq))] }) }));
}
function PrinterRow({ printer, canManage, testing, toggling, onEdit, onToggle, onTest, }) {
    return (_jsxs("li", { className: "flex flex-wrap items-center gap-3 px-2 py-3", children: [_jsx("span", { className: "flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-500", "aria-hidden": true, children: _jsx(Printer, { className: "h-5 w-5" }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsxs("p", { className: "flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900", children: [printer.name, printer.isDefault && (_jsxs(Badge, { tone: "green", children: [_jsx(Star, { className: "mr-1 h-3 w-3", "aria-hidden": true }), " ", t.default] })), !printer.active && _jsx(Badge, { tone: "slate", children: en.common.inactive })] }), _jsxs("p", { className: "mt-0.5 font-mono text-xs text-slate-500", children: [printer.host, ":", printer.port, " \u00B7 ", t.width(printer.width)] })] }), canManage && (_jsxs("div", { className: "flex flex-wrap gap-2", children: [_jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(Send, { className: "h-4 w-4" }), disabled: testing || !printer.active, onClick: onTest, children: testing ? t.testing : t.test }), _jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(Pencil, { className: "h-4 w-4" }), onClick: onEdit, children: t.edit }), _jsx(Button, { variant: printer.active ? 'danger' : 'secondary', size: "sm", icon: printer.active ? _jsx(PowerOff, { className: "h-4 w-4" }) : _jsx(Power, { className: "h-4 w-4" }), disabled: toggling, onClick: onToggle, children: printer.active ? t.deactivate : t.activate })] }))] }));
}
function PrinterDrawer({ open, printer, onClose }) {
    const form = useForm({
        resolver,
        defaultValues: {
            name: printer?.name ?? '',
            host: printer?.host ?? '',
            port: String(printer?.port ?? 9100),
            width: String(printer?.width ?? 80),
            isDefault: printer?.isDefault ?? false,
        },
    });
    const create = useCreatePrinter();
    const update = useUpdatePrinter();
    const [serverError, setServerError] = useState(null);
    const [saved, setSaved] = useState(null);
    const toast = useToast();
    const pending = create.isPending || update.isPending;
    const submit = async (values) => {
        setServerError(null);
        const input = { name: values.name, host: values.host, port: Number(values.port), width: Number(values.width), isDefault: values.isDefault };
        try {
            if (printer) {
                await update.mutateAsync({ id: printer.id, ...input });
                toast.success(t.saved(input.name));
                onClose();
            }
            else {
                const created = await create.mutateAsync(input);
                setSaved(created.name);
                toast.success(t.created(created.name));
                onClose();
            }
        }
        catch (caught) {
            setServerError(errorText(caught));
            if (caught instanceof ApiClientError && caught.code === 'PRINTER_NAME_TAKEN') {
                form.setError('name', { type: 'server', message: caught.message });
            }
        }
    };
    // Saving edits closes the drawer; the form is shared with create, so validation is the shared schema.
    const onSubmit = (event) => {
        event.preventDefault();
        void form.handleSubmit(submit)(event);
    };
    return (_jsx(Drawer, { open: open, onClose: onClose, title: printer ? t.editTitle : t.add, children: _jsxs("form", { onSubmit: onSubmit, className: "flex min-h-full flex-col", children: [_jsxs("div", { className: "flex-1 space-y-4 p-5", children: [saved && (_jsxs("p", { className: "flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800", children: [_jsx(CheckCircle2, { className: "h-4 w-4", "aria-hidden": true }), " ", t.created(saved)] })), _jsx(Field, { label: t.name, required: true, error: form.formState.errors.name?.message, hint: t.nameHint, children: _jsx("input", { className: "field-input", maxLength: 60, autoFocus: true, ...form.register('name') }) }), _jsx(Field, { label: t.host, required: true, error: form.formState.errors.host?.message, hint: t.hostHint, children: _jsx("input", { className: "field-input font-mono", maxLength: 255, placeholder: "192.168.1.50", ...form.register('host') }) }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsx(Field, { label: t.port, required: true, error: form.formState.errors.port?.message, hint: t.portHint, children: _jsx("input", { className: "field-input font-mono", inputMode: "numeric", ...form.register('port') }) }), _jsx(Field, { label: t.paper, error: form.formState.errors.width?.message, children: _jsxs("select", { className: "field-input", ...form.register('width'), children: [_jsx("option", { value: "80", children: t.width(80) }), _jsx("option", { value: "58", children: t.width(58) })] }) })] }), _jsxs("label", { className: "flex items-start gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "mt-0.5", ...form.register('isDefault') }), _jsxs("span", { children: [_jsx("span", { className: "block font-semibold text-slate-900", children: t.setDefault }), _jsx("span", { className: "text-xs text-slate-500", children: t.setDefaultHint })] })] }), serverError && _jsx(ErrorState, { message: serverError })] }), _jsxs("div", { className: "drawer-footer flex justify-end gap-2 border-t border-slate-200 p-4", children: [_jsx(Button, { variant: "secondary", onClick: onClose, disabled: pending, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: pending, children: pending ? en.common.saving : printer ? en.common.save : t.add })] })] }) }));
}
//# sourceMappingURL=PrintersPage.js.map