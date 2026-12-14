import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** How long the exit animation runs before the drawer unmounts (matches animate-drawer-out). */
const EXIT_MS = 180;

/**
 * Side panel that slides in from the right, for forms and detail views. Confirmations stay in
 * `Dialog`. Same props as Dialog so a screen can switch with one import. The header stays put and
 * the body scrolls; a footer marked `drawer-footer` sticks to the bottom (see index.css). Escape and
 * a click on the backdrop close it; reduced-motion users get no animation (motion-safe:).
 */
export function Drawer({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const lastChildren = useRef(children);
  if (open) lastChildren.current = children;

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    // The page behind must not scroll while the drawer is open.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);

  if (!mounted && !open) return null;
  return createPortal(
    <div
      className={clsx(
        'fixed inset-0 z-50 flex justify-end bg-slate-950/40',
        closing
          ? 'pointer-events-none motion-safe:animate-overlay-out'
          : 'motion-safe:animate-overlay-in',
      )}
      onMouseDown={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx(
          'flex h-full w-full max-w-[520px] flex-col rounded-l-dialog bg-white shadow-dialog',
          closing ? 'motion-safe:animate-drawer-out' : 'motion-safe:animate-drawer-in',
          className,
        )}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {title && (
          <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-5">
            <h2 className="text-xl font-semibold text-ink">{title}</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="rounded-control p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="drawer-body min-h-0 flex-1 overflow-y-auto">
          {open ? children : lastChildren.current}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
