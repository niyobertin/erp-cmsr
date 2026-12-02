import type { ReactNode } from 'react';
export type ToastApi = {
    success: (message: string) => void;
    info: (message: string) => void;
    error: (message: string) => void;
};
export type ConfirmOptions = {
    title: string;
    message: ReactNode;
    /** Label of the confirming button, e.g. "Remove PIN". */
    confirmLabel: string;
    /** Red, destructive styling (default). Use false for a neutral confirmation. */
    danger?: boolean;
};
export declare const ToastContext: import("react").Context<ToastApi | null>;
export declare const ConfirmContext: import("react").Context<((options: ConfirmOptions) => Promise<boolean>) | null>;
/** Toasts for every "it worked" message: `const toast = useToast(); toast.success('Saved.')`. */
export declare function useToast(): ToastApi;
/** Confirmation modal before deleting, removing or switching something off. Resolves true on confirm. */
export declare function useConfirm(): (options: ConfirmOptions) => Promise<boolean>;
