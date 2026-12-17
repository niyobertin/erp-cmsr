import clsx from 'clsx';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { en } from '../../i18n/en.js';

export type SelectOption = {
  value: string;
  label: string;
  /** Second line under the label (e.g. company of a branch); also searched. */
  description?: string;
  disabled?: boolean;
  /** Short tag shown on the right, e.g. "Soon". */
  tag?: string;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  /** Accessible name when no visible <label> wraps the control. */
  'aria-label'?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Icon shown before the selected label. */
  icon?: ReactNode;
  onBlur?: () => void;
  className?: string;
  /** Classes for the trigger; defaults to the form-field look. */
  triggerClassName?: string;
};

type Position = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

const POPUP_GAP = 6;
const POPUP_MAX = 320;

/**
 * Searchable dropdown used instead of the native <select> everywhere in the back office.
 * Combobox + listbox pattern: the trigger opens a popup with a search box; arrows move, Enter picks,
 * Escape closes. The popup is portaled to <body> so dialogs and scroll areas never clip it.
 */
export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = en.select.placeholder,
  searchPlaceholder = en.select.search,
  id,
  disabled,
  invalid,
  icon,
  onBlur,
  className,
  triggerClassName,
  ...aria
}: Props) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<Position | null>(null);

  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.description ?? ''}`.toLowerCase().includes(needle),
    );
  }, [options, query]);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - POPUP_GAP - 8;
    const above = rect.top - POPUP_GAP - 8;
    const openUp = below < 220 && above > below;
    const width = Math.max(rect.width, 220);
    const left = Math.min(rect.left, window.innerWidth - width - 8);
    setPosition(
      openUp
        ? {
            left,
            width,
            bottom: window.innerHeight - rect.top + POPUP_GAP,
            maxHeight: Math.min(POPUP_MAX, above),
          }
        : { left, width, top: rect.bottom + POPUP_GAP, maxHeight: Math.min(POPUP_MAX, below) },
    );
  }, []);

  const openPopup = (initialQuery = '') => {
    if (disabled) return;
    setQuery(initialQuery);
    const index = options.findIndex((option) => option.value === value);
    setActive(initialQuery ? 0 : Math.max(index, 0));
    place();
    setOpen(true);
  };

  const close = useCallback(
    (focusTrigger = true) => {
      setOpen(false);
      setQuery('');
      if (focusTrigger) triggerRef.current?.focus();
      onBlur?.();
    },
    [onBlur],
  );

  const choose = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    onChange(option.value);
    close();
  };

  // Focus the search box when the popup opens; keep the popup attached on scroll and resize.
  useLayoutEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  // Close on a click outside the trigger and the popup.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !popupRef.current?.contains(target))
        close(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open, close]);

  // Keep the active option visible while moving with the keyboard.
  useEffect(() => {
    if (open)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
        ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  const move = (step: number) => {
    if (filtered.length === 0) return;
    let next = active;
    for (let i = 0; i < filtered.length; i += 1) {
      next = (next + step + filtered.length) % filtered.length;
      if (!filtered[next]!.disabled) break;
    }
    setActive(next);
  };

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Home':
        event.preventDefault();
        setActive(0);
        break;
      case 'End':
        event.preventDefault();
        setActive(filtered.length - 1);
        break;
      case 'Enter':
        event.preventDefault();
        choose(filtered[active]);
        break;
      case 'Escape':
        // Stop here so an enclosing dialog does not close too.
        event.preventDefault();
        event.stopPropagation();
        close();
        break;
      case 'Tab':
        close(false);
        break;
    }
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openPopup();
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      // Typing on the closed control starts a search.
      event.preventDefault();
      openPopup(event.key);
    }
  };

  const activeId = filtered[active] ? `${listId}-${active}` : undefined;

  return (
    <div className={clsx('relative', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openPopup())}
        onKeyDown={onTriggerKey}
        className={clsx(
          triggerClassName ?? 'field-input',
          'flex items-center gap-2 text-left',
          invalid && 'border-red-400 focus:border-red-500 focus:ring-red-100',
          open && !triggerClassName && 'border-brand-500 ring-4 ring-brand-100',
        )}
        {...aria}
      >
        {icon}
        <span className={clsx('min-w-0 flex-1 truncate', !selected && 'text-slate-400')}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          className={clsx(
            'h-4 w-4 shrink-0 text-slate-400 transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={popupRef}
            className="fixed z-[60] flex flex-col overflow-hidden rounded-popover border border-line bg-white shadow-pop motion-safe:animate-pop-in"
            style={{
              left: position.left,
              width: position.width,
              top: position.top,
              bottom: position.bottom,
              maxHeight: position.maxHeight,
            }}
          >
            <div className="relative p-1.5">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                ref={searchRef}
                type="text"
                role="searchbox"
                aria-label={searchPlaceholder}
                aria-controls={listId}
                aria-activedescendant={activeId}
                autoComplete="off"
                placeholder={searchPlaceholder}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={onSearchKey}
                className="h-control-sm w-full rounded-control border border-line-input bg-white pl-8 pr-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand-600 focus:outline-none focus:shadow-[var(--focus-ring)]"
              />
            </div>
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={aria['aria-label'] ?? placeholder}
              className="min-h-0 flex-1 overflow-y-auto p-1"
            >
              {filtered.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-slate-500">
                  {en.select.noMatches}
                </li>
              )}
              {filtered.map((option, index) => {
                const isSelected = option.value === value;
                return (
                  <li
                    key={option.value}
                    id={`${listId}-${index}`}
                    data-index={index}
                    data-value={option.value}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onMouseEnter={() => !option.disabled && setActive(index)}
                    // mousedown keeps focus in the search box until the choice is made
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(option)}
                    className={clsx(
                      'flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm',
                      option.disabled ? 'cursor-not-allowed text-slate-400' : 'text-slate-800',
                      index === active && !option.disabled && 'bg-brand-50 text-brand-800',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={clsx('block truncate', isSelected && 'font-semibold')}>
                        {option.label}
                      </span>
                      {option.description && (
                        <span className="block truncate text-xs text-slate-500">
                          {option.description}
                        </span>
                      )}
                    </span>
                    {option.tag && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-2xs font-semibold text-slate-500">
                        {option.tag}
                      </span>
                    )}
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
