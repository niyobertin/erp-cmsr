import clsx from 'clsx';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { en } from '../../i18n/en.js';
import { ToastContext, type ToastApi } from './feedback.js';

type Tone = 'success' | 'info' | 'error';
type ToastItem = { id: number; tone: Tone; message: string };

/** How long a toast stays on screen. Errors stay a little longer so they can be read. */
const DURATION: Record<Tone, number> = { success: 4000, info: 4000, error: 6000 };

const STYLE: Record<Tone, { icon: typeof Info; className: string }> = {
  success: {
    icon: CheckCircle2,
    className: 'border-emerald-200 text-emerald-800 [&_svg]:text-emerald-600',
  },
  info: { icon: Info, className: 'border-brand-200 text-slate-800 [&_svg]:text-brand-600' },
  error: { icon: XCircle, className: 'border-red-200 text-red-800 [&_svg]:text-red-600' },
};

/**
 * App-wide toast notifications. Every confirmation that something happened ("User saved",
 * "Code sent") goes through `useToast()`, not an inline banner. Form validation errors stay next to
 * their fields.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (tone: Tone, message: string) => {
      const id = nextId.current++;
      // Keep at most four on screen; the oldest goes first.
      setToasts((current) => [...current.slice(-3), { id, tone, message }]);
      setTimeout(() => dismiss(id), DURATION[tone]);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => push('success', message),
      info: (message) => push('info', message),
      error: (message) => push('error', message),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div
          aria-live="polite"
          className="pointer-events-none fixed right-4 top-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
        >
          {toasts.map((toast) => {
            const { icon: Icon, className } = STYLE[toast.tone];
            return (
              <div
                key={toast.id}
                role={toast.tone === 'error' ? 'alert' : 'status'}
                className={clsx(
                  'pointer-events-auto flex items-start gap-3 rounded-xl border bg-white px-4 py-3 text-sm shadow-pop motion-safe:animate-pop-in',
                  className,
                )}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p className="flex-1">{toast.message}</p>
                <button
                  type="button"
                  aria-label={en.common.dismiss}
                  onClick={() => dismiss(toast.id)}
                  className="-mr-1 rounded-md p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4 !text-current" />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
