import { Plus, Save, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError, Decimal, bomUnitCost, money, type ItemDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState, LoadingState } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useItemComponents, useItems, useReplaceComponents } from './api.js';
import { formatAmount } from './format.js';

const t = en.items.composition;

type Row = { componentItemId: string; itemCd: string; name: string; qtyUnitCd: string; costPrice: string; qty: string };

const QTY = /^\d{1,10}(\.\d{1,3})?$/;
const validQty = (value: string) => QTY.test(value.trim()) && /[1-9]/.test(value);
const lineCost = (row: Row) => (validQty(row.qty) ? money(new Decimal(row.qty).times(row.costPrice)).toFixed(2) : '—');

/**
 * Item form > Composition (CMSR-37): the components consumed per 1 unit of this item, with their cost
 * and the total unit cost. Saved on its own (PUT /items/:id/components replaces the whole list).
 */
export function CompositionEditor({ item, canManage }: { item: ItemDto; canManage: boolean }) {
  const bom = useItemComponents(item.id);
  const save = useReplaceComponents(item.id);
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<{ message: string; componentItemId?: string } | null>(null);

  useEffect(() => {
    if (bom.data && rows === null) {
      setRows(bom.data.components.map(({ componentItemId, itemCd, name, qtyUnitCd, costPrice, qty }) => ({ componentItemId, itemCd, name, qtyUnitCd, costPrice, qty })));
    }
  }, [bom.data, rows]);

  if (bom.isLoading || rows === null) return bom.isError ? <ErrorState onRetry={() => void bom.refetch()} /> : <LoadingState />;

  const invalid = rows.some((row) => !validQty(row.qty));
  const total = bomUnitCost(rows.filter((row) => validQty(row.qty)).map((row) => ({ qty: row.qty, costPrice: row.costPrice }))).toFixed(2);

  const add = (component: ItemDto) =>
    setRows([...rows, { componentItemId: component.id, itemCd: component.itemCd, name: component.name, qtyUnitCd: component.qtyUnitCd, costPrice: component.costPrice, qty: '1' }]);

  const submit = async () => {
    setError(null);
    try {
      const saved = await save.mutateAsync(rows.map((row) => ({ componentItemId: row.componentItemId, qty: row.qty.trim() })));
      setRows(saved.components.map(({ componentItemId, itemCd, name, qtyUnitCd, costPrice, qty }) => ({ componentItemId, itemCd, name, qtyUnitCd, costPrice, qty })));
      toast.success(t.saved(item.itemCd));
    } catch (caught) {
      const details = caught instanceof ApiClientError ? (caught.details as { componentItemId?: string } | undefined) : undefined;
      setError({ message: caught instanceof Error ? caught.message : en.common.error, componentItemId: details?.componentItemId });
    }
  };

  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-slate-500">{t.intro(item.qtyUnitCd)}</p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
          {error.message}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">{t.empty}</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
              <th className="rounded-l-lg px-3 py-2">{t.component}</th>
              <th className="px-3 py-2">{t.qty}</th>
              <th className="px-3 py-2 text-right">{t.cost}</th>
              <th className="px-3 py-2 text-right">{t.lineCost}</th>
              <th className="rounded-r-lg px-3 py-2" aria-label={en.items.columns.actions} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rowError = error?.componentItemId === row.componentItemId;
              return (
                <tr key={row.componentItemId} className={rowError ? 'bg-red-50' : 'border-b border-slate-100 last:border-0'}>
                  <td className="px-3 py-2">
                    <span className="block font-medium text-slate-900">{row.name}</span>
                    <span className="block font-mono text-xs text-slate-500">{row.itemCd}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <input
                        className="field-input w-28"
                        inputMode="decimal"
                        aria-label={t.qtyFor(row.name)}
                        aria-invalid={!validQty(row.qty) || undefined}
                        disabled={!canManage}
                        value={row.qty}
                        onChange={(event) => setRows(rows.map((other, i) => (i === index ? { ...other, qty: event.target.value } : other)))}
                      />
                      <span className="text-xs text-slate-500">{row.qtyUnitCd}</span>
                    </span>
                    {!validQty(row.qty) && <span className="mt-1 block text-xs text-red-600">{t.qtyInvalid}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{formatAmount(row.costPrice)}</td>
                  <td className="px-3 py-2 text-right font-mono">{lineCost(row) === '—' ? '—' : formatAmount(lineCost(row))}</td>
                  <td className="px-3 py-2 text-right">
                    {canManage && (
                      <button
                        type="button"
                        aria-label={t.remove(row.name)}
                        title={t.remove(row.name)}
                        onClick={() => setRows(rows.filter((_, i) => i !== index))}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-300 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} className="px-3 pt-3 text-right text-sm font-semibold text-slate-700">
                {t.total(item.qtyUnitCd)}
              </td>
              <td className="px-3 pt-3 text-right font-mono font-semibold text-slate-900">{formatAmount(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}

      {canManage && <ComponentSearch parent={item} exclude={rows.map((row) => row.componentItemId)} onPick={add} />}

      {canManage && (
        <div className="flex justify-end border-t border-slate-100 pt-4">
          <Button icon={<Save className="h-4 w-4" />} disabled={save.isPending || invalid} onClick={() => void submit()}>
            {save.isPending ? en.common.saving : t.save}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Finds raw materials and finished products to add (not services, not the item itself, not listed yet). */
function ComponentSearch({ parent, exclude, onPick }: { parent: ItemDto; exclude: string[]; onPick: (item: ItemDto) => void }) {
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 250);
  const results = useItems({ q: q || undefined, active: true, pageSize: 10 });
  const candidates = q
    ? (results.data?.data ?? []).filter((row) => row.itemTyCd !== 'SERVICE' && row.id !== parent.id && !exclude.includes(row.id)).slice(0, 6)
    : [];
  return (
    <div className="space-y-2">
      <label className="relative block">
        <span className="sr-only">{t.search}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input className="field-input pl-9" placeholder={t.search} value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {q && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label={t.results}>
          {results.isFetching && candidates.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{en.common.loading}</li>}
          {!results.isFetching && candidates.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{t.noResults}</li>}
          {candidates.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(row);
                  setQuery('');
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
              >
                <Plus className="h-4 w-4 text-brand-600" aria-hidden />
                <span className="flex-1 truncate font-medium text-slate-900">{row.name}</span>
                <span className="font-mono text-xs text-slate-500">{row.itemCd}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
