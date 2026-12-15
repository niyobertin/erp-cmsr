import clsx from 'clsx';
import { MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type RowMenuItem = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Why the item is disabled (shown as its tooltip). */
  hint?: string;
  danger?: boolean;
  /** Draws a divider above the item. */
  separated?: boolean;
};

/**
 * "Actions" dropdown for a table row. The menu is drawn in a portal at the button's position so a table's
 * overflow never clips it; it closes on outside click, Escape and scroll.
 */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => setAt(null);

  useEffect(() => {
    if (!at) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [at]);

  const toggle = () => {
    if (at) return close();
    const rect = button.current!.getBoundingClientRect();
    const menuHeight = items.length * 34 + 12;
    const below = rect.bottom + 4;
    setAt({
      top: below + menuHeight > window.innerHeight ? Math.max(8, rect.top - 4 - menuHeight) : below,
      right: window.innerWidth - rect.right,
    });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
        className="inline-flex h-control-sm items-center gap-1 rounded-control border border-line px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
        {label}
      </button>
      {at &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            style={{ top: at.top, right: at.right }}
            className="fixed z-50 min-w-48 rounded-popover border border-line bg-white p-1 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            {items.map((item) => (
              <div key={item.label}>
                {item.separated && <div className="my-1 h-px bg-line" aria-hidden />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.disabled ? item.hint : undefined}
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                  className={clsx(
                    'flex w-full items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-sm transition-colors',
                    item.danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100',
                    'disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent',
                  )}
                >
                  {item.icon}
                  {item.label}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
