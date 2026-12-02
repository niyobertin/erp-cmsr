import { createContext, useContext } from 'react';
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

export const ToastContext = createContext<ToastApi | null>(null);
export const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(
  null,
);

/** Toasts for every "it worked" message: `const toast = useToast(); toast.success('Saved.')`. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}

/** Confirmation modal before deleting, removing or switching something off. Resolves true on confirm. */
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return confirm;
}
