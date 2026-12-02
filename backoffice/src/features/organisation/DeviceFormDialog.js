import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ApiClientError, DEVICE_ENVIRONMENTS, createDeviceSchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useCreateDevice } from './api.js';
export function DeviceFormDialog({ open, branchId, onClose, onSaved, }) {
    return (_jsx(Drawer, { open: open, onClose: onClose, title: en.devices.newDevice, children: _jsx(DeviceForm, { branchId: branchId, onCancel: onClose, onSaved: onSaved, className: "p-5", stickyFooter: true }) }));
}
/** The device form itself, used in the dialog and in the first-run setup. */
export function DeviceForm({ branchId, onCancel, onSaved, className, stickyFooter = false, }) {
    const create = useCreateDevice(branchId);
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(createDeviceSchema),
        defaultValues: { deviceSerial: '', vsdcBaseUrl: 'http://localhost:8089', environment: 'TEST' },
    });
    const errors = form.formState.errors;
    const onSubmit = form.handleSubmit(async (raw) => {
        // Already validated by the resolver; parsing again gives the schema's output types.
        const values = createDeviceSchema.parse(raw);
        setError(null);
        try {
            const device = await create.mutateAsync(values);
            form.reset();
            onSaved(device);
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    return (_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: clsx('space-y-4', className), children: [error && _jsx(ErrorState, { message: error }), _jsx(Field, { label: en.devices.fields.deviceSerial, required: true, error: errors.deviceSerial?.message, hint: en.devices.fields.deviceSerialHint, children: _jsx("input", { className: "field-input font-mono", ...form.register('deviceSerial') }) }), _jsx(Field, { label: en.devices.fields.vsdcBaseUrl, required: true, error: errors.vsdcBaseUrl?.message, hint: en.devices.fields.vsdcBaseUrlHint, children: _jsx("input", { className: "field-input font-mono", type: "url", ...form.register('vsdcBaseUrl') }) }), _jsx(Field, { label: en.devices.fields.environment, error: errors.environment?.message, children: _jsx(Controller, { control: form.control, name: "environment", render: ({ field }) => (_jsx(SearchSelect, { value: field.value ?? 'TEST', onChange: field.onChange, onBlur: field.onBlur, options: DEVICE_ENVIRONMENTS.map((value) => ({
                            value,
                            label: en.devices.environments[value] ?? value,
                        })) })) }) }), _jsxs("div", { className: clsx('flex justify-end gap-3 border-t border-slate-100 pt-4', stickyFooter && 'drawer-footer'), children: [onCancel && (_jsx(Button, { variant: "secondary", onClick: onCancel, children: en.common.cancel })), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting ? en.common.saving : en.devices.newDevice })] })] }));
}
//# sourceMappingURL=DeviceFormDialog.js.map