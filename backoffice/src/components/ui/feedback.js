import { createContext, useContext } from 'react';
export const ToastContext = createContext(null);
export const ConfirmContext = createContext(null);
/** Toasts for every "it worked" message: `const toast = useToast(); toast.success('Saved.')`. */
export function useToast() {
    const api = useContext(ToastContext);
    if (!api)
        throw new Error('useToast must be used inside <ToastProvider>');
    return api;
}
/** Confirmation modal before deleting, removing or switching something off. Resolves true on confirm. */
export function useConfirm() {
    const confirm = useContext(ConfirmContext);
    if (!confirm)
        throw new Error('useConfirm must be used inside <ConfirmProvider>');
    return confirm;
}
//# sourceMappingURL=feedback.js.map