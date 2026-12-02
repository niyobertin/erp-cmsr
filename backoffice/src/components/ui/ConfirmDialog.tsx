import { AlertTriangle } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { en } from '../../i18n/en.js';
import { Button } from './Button.js';
import { ConfirmContext, type ConfirmOptions } from './feedback.js';
import { Dialog } from './Popover.js';

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

/**
 * Confirmation modal for anything that deletes, removes or switches something off.
 * `const confirm = useConfirm(); if (!(await confirm({...}))) return;`
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const current = useRef<Pending | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        current.current?.resolve(false);
        const next = { ...options, resolve };
        current.current = next;
        setPending(next);
        setOpen(true);
      }),
    [],
  );

  const settle = useCallback((ok: boolean) => {
    current.current?.resolve(ok);
    current.current = null;
    setOpen(false);
  }, []);

  const danger = pending?.danger ?? true;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog open={open} onClose={() => settle(false)} title={pending?.title} className="max-w-md">
        {pending && (
          <div className="space-y-5 p-5">
            <div className="flex gap-3">
              {danger && (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                </span>
              )}
              <div className="pt-1.5 text-sm text-slate-600">{pending.message}</div>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => settle(false)} autoFocus>
                {en.common.cancel}
              </Button>
              <Button variant={danger ? 'dangerSolid' : 'primary'} onClick={() => settle(true)}>
                {pending.confirmLabel}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}
