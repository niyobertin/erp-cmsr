import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiClientError, Decimal, cancelImportSchema, mapImportSchema, type ImportItemDto, type ItemDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useWarehouses } from '../inventory/api.js';
import { ItemSearchPicker } from '../inventory/parts.js';
import { formatMoney } from '../reports/format.js';
import { useCancelImport, useMapImport } from './api.js';

const t = en.imports;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Map a declaration line to one of our items with its total landed cost (CMSR-67). */
export function MapImportDialog({ row, onClose }: { row: ImportItemDto | null; onClose: () => void }) {
  const map = useMapImport();
  const toast = useToast();
  const warehouses = useWarehouses();
  const [item, setItem] = useState<ItemDto | null>(null);
  const [landedCost, setLandedCost] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [factor, setFactor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setItem(null);
    setLandedCost(row?.landedCost && row.mappedItemId ? row.landedCost : '');
    setWarehouseId(row?.warehouseId ?? '');
    setFactor(row?.unitConversion && row.unitConversion !== '1' ? row.unitConversion : '');
    setError(null);
    setFieldErrors({});
  }, [row?.id, row?.mappedItemId, row?.landedCost, row?.warehouseId, row?.unitConversion]);

  const unitsDiffer = Boolean(row?.qtyUnitCd && item && row.qtyUnitCd !== item.qtyUnitCd);
  const ourQty = row && unitsDiffer && Number(factor) > 0 ? new Decimal(row.qty).times(factor) : row ? new Decimal(row.qty) : null;
  const unitCost = ourQty && ourQty.greaterThan(0) && Number(landedCost) > 0 ? new Decimal(landedCost).dividedBy(ourQty) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!row) return;
    setError(null);
    if (!item) {
      setFieldErrors({ itemId: t.map.chooseItem });
      return;
    }
    const parsed = mapImportSchema.safeParse({ itemId: item.id, landedCost, warehouseId: warehouseId || undefined, conversionFactor: unitsDiffer ? factor : undefined });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    try {
      await map.mutateAsync({ id: row.id, ...parsed.data });
      toast.success(t.map.saved);
      onClose();
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'UNIT_CONVERSION_REQUIRED') setFieldErrors({ conversionFactor: caught.message });
      else setError(errorText(caught));
    }
  };

  return (
    <Dialog open={row !== null} onClose={onClose} title={row ? t.map.title(row.declarationNo) : undefined} className="max-w-lg">
      {row && (
        <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
          <p className="text-sm text-slate-600">{t.map.intro}</p>
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <span className="font-medium text-slate-900">{row.itemName}</span>
            <span className="block text-xs text-slate-500">
              {formatMoney(row.qty)} {row.qtyUnitCd ?? ''} · HS {row.hsCode}
              {row.originCountry ? ` · ${row.originCountry}` : ''}
            </span>
          </div>
          <Field label={t.map.item} required error={fieldErrors.itemId}>
            <div className="space-y-1">
              <ItemSearchPicker onPick={setItem} placeholder={t.map.pickItem} />
              {item && (
                <p className="text-sm font-medium text-slate-800">
                  {item.name} <span className="font-mono text-xs text-slate-500">{item.itemCd} · {item.qtyUnitCd}</span>
                </p>
              )}
              <Link to="/catalogue/items" className="block text-xs text-brand-700 hover:underline">
                {t.map.createItem}
              </Link>
            </div>
          </Field>
          <Field label={t.map.landedCost} required error={fieldErrors.landedCost}>
            <input className="field-input font-mono" type="number" min="0" step="0.01" value={landedCost} onChange={(event) => setLandedCost(event.target.value)} />
          </Field>
          {unitsDiffer && row.qtyUnitCd && item && (
            <Field label={t.map.conversion(row.qtyUnitCd, item.qtyUnitCd)} required error={fieldErrors.conversionFactor} hint={t.map.conversionHint(row.qtyUnitCd, item.qtyUnitCd)}>
              <input className="field-input font-mono" type="number" min="0" step="any" value={factor} onChange={(event) => setFactor(event.target.value)} />
            </Field>
          )}
          <Field label={t.map.warehouse} error={fieldErrors.warehouseId}>
            <select className="field-input" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              <option value="">{t.map.defaultWarehouse}</option>
              {warehouses.data?.filter((warehouse) => warehouse.active).map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </Field>
          {unitCost && <p className="text-xs text-slate-500">{t.map.unitCost(formatMoney(unitCost.toFixed(2)))}</p>}
          {error && <ErrorState message={error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={map.isPending}>
              {en.common.cancel}
            </Button>
            <Button type="submit" disabled={map.isPending}>
              {map.isPending ? en.common.saving : t.map.save}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Cancel a declaration with a reason (CMSR-67): RRA gets status 4, no stock moves. */
export function CancelImportDialog({ row, onClose }: { row: ImportItemDto | null; onClose: () => void }) {
  const cancel = useCancelImport();
  const toast = useToast();
  const [remark, setRemark] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setRemark('');
    setError(null);
  }, [row?.id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!row) return;
    const parsed = cancelImportSchema.safeParse({ remark });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? en.common.error);
      return;
    }
    setError(null);
    try {
      await cancel.mutateAsync({ id: row.id, ...parsed.data });
      toast.success(t.cancelDialog.done);
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <Dialog open={row !== null} onClose={onClose} title={t.cancelDialog.title} className="max-w-md">
      {row && (
        <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
          <p className="text-sm text-slate-600">
            {row.declarationNo} · {row.itemName}. {t.cancelDialog.message}
          </p>
          <Field label={t.cancelDialog.reason} required>
            <textarea className="field-input" rows={2} maxLength={200} autoFocus value={remark} onChange={(event) => setRemark(event.target.value)} />
          </Field>
          {error && <ErrorState message={error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={cancel.isPending}>
              {t.cancelDialog.keep}
            </Button>
            <Button type="submit" variant="dangerSolid" disabled={cancel.isPending}>
              {t.cancelDialog.confirm}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
