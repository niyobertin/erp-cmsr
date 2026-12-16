import { useState, type FormEvent } from 'react';
import type { PurchaseDetailDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { formatQty } from '../inventory/format.js';
import { formatMoney } from '../reports/format.js';
import { usePurchase, useReturnPurchase } from './api.js';

const t = en.purchases.detail;

/** A purchase or return with its lines; an approved purchase can be returned (partly) to the supplier. */
export function PurchaseDrawer({ id, onClose, canManage }: { id: string | null; onClose: () => void; canManage: boolean }) {
  const purchase = usePurchase(id);
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={t.title}>
      {purchase.isLoading && <LoadingState />}
      {purchase.isError && <ErrorState message={purchase.error.message} onRetry={() => void purchase.refetch()} />}
      {purchase.data && <Body key={purchase.data.id} purchase={purchase.data} canManage={canManage} onClose={onClose} />}
    </Drawer>
  );
}

function Body({ purchase, canManage, onClose }: { purchase: PurchaseDetailDto; canManage: boolean; onClose: () => void }) {
  const toast = useToast();
  const [key] = useState(() => crypto.randomUUID());
  const doReturn = useReturnPurchase(purchase.id, key);
  const [returning, setReturning] = useState(false);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isReturn = purchase.receiptTypeCd === 'R';
  const returnable = canManage && !isReturn && purchase.status === 'APPROVED' && purchase.lines.some((line) => Number(line.returnableQty) > 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const lines = Object.entries(qty)
      .filter(([, value]) => Number(value) > 0)
      .map(([itemSeq, value]) => ({ itemSeq: Number(itemSeq), qty: Number(value) }));
    const over = lines.find((line) => line.qty > Number(purchase.lines.find((row) => row.itemSeq === line.itemSeq)?.returnableQty ?? 0));
    if (lines.length === 0) return setError(t.nothingToReturn);
    if (over) return setError(t.overReturn);
    if (reason.trim().length < 3) return setError(t.reasonRequired);
    setError(null);
    try {
      const created = await doReturn.mutateAsync({ reason: reason.trim(), lines });
      toast.success(t.returned(created.invcNo ?? 0));
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <div><dt className="text-xs font-semibold text-slate-500">{t.number}</dt><dd className="font-mono font-semibold">{purchase.invcNo}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.type}</dt><dd>{isReturn ? <Badge tone="amber">{t.returnOf(purchase.orgInvcNo)}</Badge> : <Badge tone="blue">{purchase.registrationType === 'A' ? t.fromRra : t.manual}</Badge>}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.supplier}</dt><dd className="font-medium">{purchase.supplierName}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.date}</dt><dd>{purchase.purchaseDate}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.total}</dt><dd className="font-mono font-semibold">{isReturn ? '-' : ''}{formatMoney(purchase.totalAmount)}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.vat}</dt><dd className="font-mono">{formatMoney(purchase.totTaxAmt)}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">{t.purchaseCode}</dt><dd className="font-mono">{purchase.purchaseCode ?? '—'}</dd></div>
        {purchase.remark && <div className="col-span-2"><dt className="text-xs font-semibold text-slate-500">{t.remark}</dt><dd>{purchase.remark}</dd></div>}
        {purchase.syncError && <div className="col-span-2 rounded-lg bg-red-50 p-3 text-red-800" role="alert">{purchase.syncError}</div>}
      </dl>

      <form onSubmit={(event) => void submit(event)} noValidate>
        <ul aria-label={t.lines} className="space-y-2">
          {purchase.lines.map((line) => (
            <li key={line.itemSeq} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{line.itemName}</p>
                  <p className="font-mono text-xs text-slate-500">{line.itemCd} · {line.taxTyCd}</p>
                </div>
                <p className="text-right font-mono text-sm">{formatQty(line.qty)} × {formatMoney(line.unitPrice)} = <span className="font-semibold">{formatMoney(line.totalAmt)}</span></p>
              </div>
              {returning && line.returnableQty !== null && (
                <div className="mt-2 flex items-center gap-2">
                  <label htmlFor={`return-qty-${line.itemSeq}`} className="text-xs font-semibold text-slate-700">{t.returnQty}</label>
                  <input id={`return-qty-${line.itemSeq}`} inputMode="decimal" className="field-input w-28" value={qty[line.itemSeq] ?? ''} onChange={(event) => setQty((current) => ({ ...current, [line.itemSeq]: event.target.value }))} aria-describedby={`return-max-${line.itemSeq}`} />
                  <span id={`return-max-${line.itemSeq}`} className="text-xs text-slate-500">{t.max(formatQty(line.returnableQty))}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {returning && (
          <div className="mt-4 space-y-2">
            <label htmlFor="return-reason" className="block text-sm font-medium text-slate-700">{t.reason}</label>
            <textarea id="return-reason" className="field-input min-h-[64px] w-full" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={400} />
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {returnable && (
          <div className="drawer-footer mt-4 flex justify-end gap-2">
            {returning ? (
              <>
                <Button variant="secondary" onClick={() => setReturning(false)}>{en.common.cancel}</Button>
                <Button type="submit" variant="dangerSolid" disabled={doReturn.isPending}>{doReturn.isPending ? t.returning : t.confirmReturn}</Button>
              </>
            ) : (
              <Button variant="danger" onClick={() => setReturning(true)}>{t.return}</Button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
