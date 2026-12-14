import type { ItemDto } from '@cmsr/shared';
import { EmptyState } from '../../components/ui/Card.js';

export type EditableLine = { itemId: string; qty: string; discountRate: number };

type Labels = { addItem: string; noItems: string; quantity: string; discount: string; remove: string };

/**
 * Item lines of a wholesale document (sales order or invoice): pick an item, then set the quantity and the
 * line discount. Prices are never typed here: they come from the customer's price group on the server.
 */
export function LinesEditor({
  items,
  lines,
  onChange,
  labels,
}: {
  items: ItemDto[];
  lines: EditableLine[];
  onChange: (lines: EditableLine[]) => void;
  labels: Labels;
}) {
  const update = (index: number, patch: Partial<EditableLine>) =>
    onChange(lines.map((line, row) => (row === index ? { ...line, ...patch } : line)));
  return (
    <div className="space-y-3">
      <select
        aria-label={labels.addItem}
        className="field-input max-w-[320px]"
        value=""
        onChange={(event) => {
          if (event.target.value) onChange([...lines, { itemId: event.target.value, qty: '1', discountRate: 0 }]);
        }}
      >
        <option value="">{labels.addItem}</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {item.defaultPrice} RWF
          </option>
        ))}
      </select>
      <div className="space-y-2">
        {lines.map((line, index) => (
          <div
            key={`${line.itemId}-${index}`}
            className="grid grid-cols-[1fr_96px_96px_auto] items-center gap-2 rounded-lg border border-slate-200 p-3"
          >
            <span className="truncate text-sm font-medium text-slate-700">
              {items.find((item) => item.id === line.itemId)?.name ?? line.itemId}
            </span>
            <input
              aria-label={`${labels.quantity} ${index + 1}`}
              type="number"
              min="0.001"
              step="0.001"
              className="field-input"
              value={line.qty}
              onChange={(event) => update(index, { qty: event.target.value })}
            />
            <input
              aria-label={`${labels.discount} ${index + 1}`}
              type="number"
              min="0"
              max="100"
              step="0.01"
              className="field-input"
              value={line.discountRate}
              onChange={(event) => update(index, { discountRate: Number(event.target.value) })}
            />
            <button
              type="button"
              className="text-xs font-semibold text-red-600"
              onClick={() => onChange(lines.filter((_, row) => row !== index))}
            >
              {labels.remove}
            </button>
          </div>
        ))}
        {lines.length === 0 && <EmptyState message={labels.noItems} />}
      </div>
    </div>
  );
}
