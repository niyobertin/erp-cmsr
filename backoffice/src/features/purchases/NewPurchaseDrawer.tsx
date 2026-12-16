import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { createPurchaseSchema, toKigaliIsoDate } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useItems } from '../items/api.js';
import { useRraCodes } from '../rra/api.js';
import { useSuppliers } from '../suppliers/api.js';
import { useCreatePurchase } from './api.js';

const t = en.purchases.form;
type Line = { key: number; itemId: string; qty: string; unitPrice: string; discountRate: string };

/** New manual purchase (supplier without EBM). Prices are VAT-inclusive, as on the supplier's invoice. */
export function NewPurchaseDrawer({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const toast = useToast();
  const [key] = useState(() => crypto.randomUUID());
  const create = useCreatePurchase(key);
  const suppliers = useSuppliers({ pageSize: 100 });
  const items = useItems({ pageSize: 100 });
  const payments = useRraCodes('07');
  const [supplierId, setSupplierId] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toKigaliIsoDate());
  const [paymentTypeCd, setPaymentTypeCd] = useState('01');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseCode, setPurchaseCode] = useState('');
  const [lines, setLines] = useState<Line[]>([{ key: 1, itemId: '', qty: '', unitPrice: '', discountRate: '0' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const itemById = useMemo(() => new Map((items.data?.data ?? []).map((item) => [item.id, item])), [items.data]);

  const total = lines.reduce((sum, line) => {
    const amount = Number(line.qty) * Number(line.unitPrice) * (1 - Number(line.discountRate || 0) / 100);
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);

  const update = (key: number, patch: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = createPurchaseSchema.safeParse({
      supplierId,
      purchaseDate,
      paymentTypeCd,
      supplierInvoiceNo,
      purchaseCode,
      lines: lines.map(({ itemId, qty, unitPrice, discountRate }) => ({ itemId, qty, unitPrice, discountRate })),
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
      return;
    }
    setErrors({});
    try {
      const created = await create.mutateAsync(parsed.data);
      toast.success(t.saved(created.invcNo ?? 0));
      onCreated(created.id);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  const err = (path: string) => errors[path] && <p className="mt-1 text-xs font-medium text-red-700">{errors[path]}</p>;
  return (
    <Drawer open onClose={onClose} title={t.title}>
      <form onSubmit={(event) => void submit(event)} className="space-y-5" noValidate>
        <p className="text-sm text-slate-600">{t.intro}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="purchase-supplier" className="mb-1 block text-sm font-medium text-slate-700">{t.supplier}</label>
            <SearchSelect id="purchase-supplier" aria-label={t.supplier} value={supplierId} onChange={setSupplierId} invalid={Boolean(errors.supplierId)} placeholder={t.chooseSupplier} options={(suppliers.data?.data ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: row.tin ? `${row.name} · ${row.tin}` : row.name }))} />
            {err('supplierId')}
          </div>
          <div>
            <label htmlFor="purchase-date" className="mb-1 block text-sm font-medium text-slate-700">{t.date}</label>
            <input id="purchase-date" type="date" className="field-input" value={purchaseDate} max={toKigaliIsoDate()} onChange={(event) => setPurchaseDate(event.target.value)} />
            {err('purchaseDate')}
          </div>
          <div>
            <label htmlFor="purchase-invoice" className="mb-1 block text-sm font-medium text-slate-700">{t.supplierInvoice}</label>
            <input id="purchase-invoice" inputMode="numeric" className="field-input" value={supplierInvoiceNo} onChange={(event) => setSupplierInvoiceNo(event.target.value)} />
            {err('supplierInvoiceNo')}
          </div>
          <div>
            <label htmlFor="purchase-code" className="mb-1 block text-sm font-medium text-slate-700">{t.purchaseCode}</label>
            <input id="purchase-code" className="field-input font-mono" maxLength={6} autoComplete="off" value={purchaseCode} onChange={(event) => setPurchaseCode(event.target.value)} />
            {err('purchaseCode')}
          </div>
          <div>
            <label htmlFor="purchase-payment" className="mb-1 block text-sm font-medium text-slate-700">{t.payment}</label>
            <SearchSelect id="purchase-payment" aria-label={t.payment} value={paymentTypeCd} onChange={setPaymentTypeCd} options={(payments.data ?? []).map((code) => ({ value: code.cd, label: code.name }))} />
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-800">{t.items}</legend>
          {err('lines')}
          {lines.map((line, index) => {
            const item = itemById.get(line.itemId);
            return (
              <div key={line.key} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <label htmlFor={`purchase-item-${line.key}`} className="mb-1 block text-xs font-semibold text-slate-700">{t.item(index + 1)}</label>
                    <SearchSelect id={`purchase-item-${line.key}`} aria-label={t.item(index + 1)} value={line.itemId} onChange={(value) => update(line.key, { itemId: value })} invalid={Boolean(errors[`lines.${index}.itemId`])} placeholder={t.chooseItem} options={(items.data?.data ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: `${row.name} · ${row.itemCd} · ${row.taxTyCd}` }))} />
                    {err(`lines.${index}.itemId`)}
                  </div>
                  {lines.length > 1 && (
                    <Button variant="ghost" size="sm" aria-label={t.removeLine(index + 1)} icon={<Trash2 className="h-4 w-4" />} onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))} className="mt-6" />
                  )}
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      ['qty', t.qty, line.qty],
                      ['unitPrice', t.price, line.unitPrice],
                      ['discountRate', t.discount, line.discountRate],
                    ] as const
                  ).map(([field, label, value]) => (
                    <div key={field}>
                      <label htmlFor={`purchase-${field}-${line.key}`} className="mb-1 block text-xs font-semibold text-slate-700">{label}</label>
                      <input id={`purchase-${field}-${line.key}`} inputMode="decimal" className="field-input" value={value} onChange={(event) => update(line.key, { [field]: event.target.value })} aria-invalid={Boolean(errors[`lines.${index}.${field}`]) || undefined} />
                      {err(`lines.${index}.${field}`)}
                    </div>
                  ))}
                </div>
                {item && <p className="mt-2 text-xs text-slate-500">{t.taxNote(item.taxTyCd)}</p>}
              </div>
            );
          })}
          <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((current) => [...current, { key: Math.max(...current.map((row) => row.key)) + 1, itemId: '', qty: '', unitPrice: '', discountRate: '0' }])}>
            {t.addLine}
          </Button>
        </fieldset>

        <div className="drawer-footer flex items-center justify-between gap-3">
          <p className="text-sm">
            {t.total} <span className="font-mono text-lg font-bold" aria-live="polite">{total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>{en.common.cancel}</Button>
            <Button type="submit" disabled={create.isPending}>{create.isPending ? t.saving : t.save}</Button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}
