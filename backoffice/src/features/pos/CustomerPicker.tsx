import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, Plus, User, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CustomerDto, CustomerListDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { CustomerFormDialog } from '../customers/CustomerFormDialog.js';

export type CustomerPickerHandle = { open: () => void };

/**
 * Customer dropdown of the till (CMSR-49): search by name, TIN, mobile or customer no.; "Walk-in" clears
 * the customer. When nobody matches, "New customer" opens the customer drawer (with the RRA TIN check)
 * and the saved customer is selected at once. F4 opens it.
 */
export const CustomerPicker = forwardRef<CustomerPickerHandle, { value: CustomerDto | null; onChange: (customer: CustomerDto | null) => void }>(function CustomerPicker(
  { value, onChange },
  ref,
) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState<{ seq: number } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const q = useDebouncedValue(text.trim(), 200);
  const results = useQuery({
    queryKey: ['pos', 'customers', q],
    queryFn: () => api.get<CustomerListDto>(`/api/v1/customers?active=true&pageSize=8${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    enabled: open,
  });
  const rows = results.data?.data ?? [];

  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
    else setText('');
  }, [open]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const close = (event: MouseEvent) => box.current && !box.current.contains(event.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (customer: CustomerDto | null) => {
    onChange(customer);
    setOpen(false);
  };
  const create = () => {
    setOpen(false);
    setCreating({ seq: (creating?.seq ?? 0) + 1 });
    setDrawerOpen(true);
  };

  return (
    <div ref={box} className="relative">
      <div className={clsx('flex h-10 items-center gap-2 rounded-control border bg-white px-3 transition-colors', open ? 'border-brand-600 shadow-[var(--focus-ring)]' : 'border-line-input hover:border-line-hover')}>
        <User className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        {open ? (
          <input
            ref={input}
            role="combobox"
            aria-expanded
            aria-label="Find customer"
            placeholder="Name, TIN, mobile or customer no."
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') setActive((index) => Math.min(index + 1, rows.length - 1));
              else if (event.key === 'ArrowUp') setActive((index) => Math.max(index - 1, 0));
              else if (event.key === 'Enter') {
                event.preventDefault();
                if (rows[active]) pick(rows[active]!);
                else if (q) create();
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                setOpen(false);
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="h-full min-w-0 flex-1 truncate text-left text-sm" data-testid="customer-button">
            {value ? `${value.name}${value.tin ? ` · TIN ${value.tin}` : ''}` : 'Walk-in customer · F4'}
          </button>
        )}
        {value && !open ? (
          <button type="button" aria-label="Remove customer (walk-in)" onClick={() => onChange(null)} className="rounded-control p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        )}
      </div>

      {open && (
        <div role="listbox" aria-label="Customers" className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-popover border border-line bg-white shadow-pop">
          <button type="button" role="option" aria-selected={false} onClick={() => pick(null)} className="flex w-full items-center gap-2 border-b border-slate-100 px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50">
            Walk-in customer (no customer)
          </button>
          <div className="max-h-72 overflow-y-auto">
            {results.isLoading && <p className="px-3 py-2 text-sm text-slate-500">Searching…</p>}
            {results.isSuccess && rows.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">No customer found{q ? ` for “${q}”` : ''}.</p>}
            {rows.map((customer, index) => (
              <button
                key={customer.id}
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(customer)}
                className={clsx('block w-full px-3 py-2 text-left', index === active ? 'bg-brand-50' : 'hover:bg-slate-50')}
              >
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  {customer.name}
                  {customer.isBusiness && <span className="rounded-full bg-brand-100 px-2 text-2xs font-medium text-brand-700">Business</span>}
                  {customer.priceGroup && <span className="rounded-full bg-slate-100 px-2 text-2xs font-medium text-slate-600">Group {customer.priceGroup}</span>}
                </span>
                <span className="block text-xs text-slate-500">{[customer.tin && `TIN ${customer.tin}`, customer.mobile, `No. ${customer.custNo}`].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={create} className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left font-semibold text-brand-700 hover:bg-brand-50">
            <Plus className="h-4 w-4" aria-hidden /> New customer
          </button>
        </div>
      )}

      {creating && (
        <CustomerFormDialog
          key={creating.seq}
          open={drawerOpen}
          customer={null}
          onClose={() => setDrawerOpen(false)}
          onSaved={(saved) => {
            setDrawerOpen(false);
            onChange(saved);
          }}
        />
      )}
    </div>
  );
});
