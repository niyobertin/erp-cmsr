import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Check, Copy, KeyRound, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, pinValueSchema } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useResetPassword, useSetPin } from './api.js';
import { useConfirm } from '../../components/ui/feedback.js';
const displayName = (user) => user.fullName ?? user.username;
const message = (caught) => caught instanceof ApiClientError ? caught.message : en.common.error;
/**
 * Two steps: confirm, then show the one-time temporary password from the API. It lives only in this
 * component's state and is gone when the dialog closes.
 */
export function ResetPasswordDialog({ open, user, onClose, onDone, }) {
    const reset = useResetPassword();
    const [temporary, setTemporary] = useState(null);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState(null);
    const generate = async () => {
        setError(null);
        try {
            setTemporary((await reset.mutateAsync(user.id)).temporaryPassword);
        }
        catch (caught) {
            setError(message(caught));
        }
    };
    const finish = () => {
        setTemporary(null);
        onDone(en.users.passwordReset(displayName(user)));
    };
    const copy = async () => {
        if (!temporary)
            return;
        await navigator.clipboard.writeText(temporary);
        setCopied(true);
    };
    return (_jsx(Dialog, { open: open, onClose: temporary ? finish : onClose, title: temporary ? en.users.tempTitle : en.users.resetTitle(displayName(user)), children: temporary ? (_jsxs("div", { className: "space-y-4 p-5", children: [_jsx("p", { className: "text-sm text-slate-600", children: en.users.tempText(displayName(user)) }), _jsxs("div", { className: "flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3", children: [_jsx("code", { className: "flex-1 select-all font-mono text-xl font-bold tracking-[0.15em] text-slate-900", "data-testid": "temporary-password", children: temporary }), _jsx(Button, { variant: "secondary", icon: copied ? _jsx(Check, { className: "h-4 w-4" }) : _jsx(Copy, { className: "h-4 w-4" }), onClick: () => void copy(), children: copied ? en.users.copied : en.users.copy })] }), _jsx("div", { className: "flex justify-end border-t border-slate-100 pt-4", children: _jsx(Button, { onClick: finish, children: en.users.tempDone }) })] })) : (_jsxs("div", { className: "space-y-4 p-5", children: [_jsx("p", { className: "text-sm text-slate-600", children: en.users.resetText }), error && _jsx(ErrorState, { message: error }), _jsxs("div", { className: "flex justify-end gap-3 border-t border-slate-100 pt-4", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: en.common.cancel }), _jsx(Button, { autoFocus: true, disabled: reset.isPending, icon: _jsx(KeyRound, { className: "h-4 w-4" }), onClick: () => void generate(), children: reset.isPending ? en.common.saving : en.users.resetButton })] })] })) }));
}
export function PinDialog({ open, user, onClose, onDone, }) {
    const setPin = useSetPin();
    const confirm = useConfirm();
    const [pin, setPinValue] = useState('');
    const [error, setError] = useState(null);
    const save = async (value) => {
        setError(null);
        if (value !== null) {
            const parsed = pinValueSchema.safeParse(value);
            if (!parsed.success)
                return setError(parsed.error.issues[0]?.message ?? en.common.error);
        }
        try {
            await setPin.mutateAsync({ id: user.id, pin: value });
            onDone(value === null
                ? en.users.pinRemoved(displayName(user))
                : en.users.pinSaved(displayName(user)));
        }
        catch (caught) {
            setError(message(caught));
        }
    };
    return (_jsx(Drawer, { open: open, onClose: onClose, title: en.users.pinTitle(displayName(user)), children: _jsxs("form", { onSubmit: (event) => {
                event.preventDefault();
                void save(pin);
            }, noValidate: true, className: "space-y-4 p-5", children: [_jsx("p", { className: "text-sm text-slate-600", children: en.users.pinText }), _jsx(Field, { label: en.users.newPin, required: true, error: error ?? undefined, hint: en.users.fields.pinHint, children: _jsx("input", { className: "field-input font-mono tracking-[0.4em]", type: "password", inputMode: "numeric", maxLength: 6, autoComplete: "off", autoFocus: true, value: pin, onChange: (event) => setPinValue(event.target.value.replace(/\D/g, '')) }) }), _jsxs("div", { className: "flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-4", children: [user.hasPin ? (_jsx(Button, { variant: "danger", disabled: setPin.isPending, icon: _jsx(Trash2, { className: "h-4 w-4" }), onClick: async () => {
                                const ok = await confirm({
                                    title: en.users.removePinConfirm.title,
                                    message: en.users.removePinConfirm.text(displayName(user)),
                                    confirmLabel: en.users.removePin,
                                });
                                if (ok)
                                    await save(null);
                            }, children: en.users.removePin })) : (_jsx("span", {})), _jsxs("div", { className: "flex gap-3", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: setPin.isPending, icon: _jsx(Save, { className: "h-4 w-4" }), children: setPin.isPending ? en.common.saving : en.users.savePin })] })] })] }) }));
}
//# sourceMappingURL=CredentialDialogs.js.map