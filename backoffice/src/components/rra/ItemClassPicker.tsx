import clsx from 'clsx';
import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ItemClassDto } from '@cmsr/shared';
import { useItemClassSearch } from '../../features/rra/api.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';

/** Typing pause before searching (CMSR-26). */
export const ITEM_CLASS_DEBOUNCE_MS = 250;

type Props = {
  /** Selected class, or null. */
  value: ItemClassDto | null;
  onChange: (value: ItemClassDto | null) => void;
  /** Restrict to one classification level. */
  level?: number;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  'aria-label'?: string;
};

/**
 * RRA item classification picker (CMSR-26). Digits search by code prefix, words by name similarity;
 * the API is queried 250 ms after the last keystroke. Combobox + listbox pattern: arrows move,
 * Enter picks, Escape closes.
 */
export function ItemClassPicker({ value, onChange, level, id, disabled, invalid, ...aria }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = useDebouncedValue(text.trim(), ITEM_CLASS_DEBOUNCE_MS);
  const search = useItemClassSearch(query, level);
  const results = open ? (search.data ?? []) : [];
  const waiting = open && (search.isFetching || query !== text.trim());

  useEffect(() => setActive(0), [query]);

  const pick = (row: ItemClassDto) => {
    onChange(row);
    setText('');
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, Math.max(results.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && open && results[active]) {
      event.preventDefault();
      pick(results[active]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      {value && !open ? (
        <div
          className={clsx(
            'flex h-control w-full items-center gap-2 rounded-control border bg-white px-3 text-sm',
            invalid ? 'border-red-400' : 'border-slate-300',
            disabled && 'bg-slate-50 text-slate-400',
          )}
        >
          <button
            type="button"
            id={inputId}
            disabled={disabled}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => {
              setOpen(true);
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
            {...aria}
          >
            <span className="font-mono text-xs font-semibold text-brand-700">{value.code}</span>
            <span className="truncate text-slate-800">{value.name}</span>
          </button>
          {!disabled && (
            <button type="button" onClick={() => onChange(null)} className="text-slate-400 hover:text-slate-600" aria-label={en.rra.itemClassPicker.clear}>
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && results[active] ? `${listId}-${results[active].code}` : undefined}
            aria-invalid={invalid || undefined}
            autoComplete="off"
            disabled={disabled}
            value={text}
            placeholder={en.rra.itemClassPicker.placeholder}
            onChange={(event) => {
              setText(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
            className={clsx(
              'h-control w-full rounded-control border border-line-input bg-white pl-9 pr-9 text-sm outline-none focus:border-brand-600 focus:shadow-[var(--focus-ring)]',
              invalid ? 'border-red-400' : 'border-slate-300',
            )}
            {...aria}
          />
          {waiting && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" aria-label={en.rra.itemClassPicker.searching} />}
        </div>
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1.5 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {search.isError && <li className="px-3 py-2 text-sm text-red-600">{en.common.error}</li>}
          {!search.isError && results.length === 0 && !waiting && (
            <li className="px-3 py-2 text-sm text-slate-500">{en.rra.itemClassPicker.noResults}</li>
          )}
          {results.map((row, index) => (
            <li
              key={row.code}
              id={`${listId}-${row.code}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(row)}
              onMouseEnter={() => setActive(index)}
              className={clsx('flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 text-sm', index === active ? 'bg-brand-50' : 'hover:bg-slate-50')}
            >
              <span className="mt-0.5 w-24 shrink-0 font-mono text-xs font-semibold text-brand-700">{row.code}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-slate-800">{row.name}</span>
                <span className="text-xs text-slate-500">
                  {en.rra.itemClassPicker.level(row.level)}
                  {row.taxTyCd ? ` · ${row.taxTyCd}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
