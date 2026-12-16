import { useEffect, useState } from 'react';
import type { IncomingPurchaseDetailDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { formatQty } from '../inventory/format.js';
import { useItems } from '../items/api.js';
import { formatMoney } from '../reports/format.js';
import { useAcceptIncoming, useIncomingPurchase, useRejectIncoming } from './api.js';
import { STATUS_TONE } from './status.js';

const t = en.purchases.incoming;

/** Lines of an RRA purchase with the item mapping, and the accept / reject actions. */
export function IncomingPurchaseDrawer({ id, onClose, canManage }: { id: string | null; onClose: () => void; canManage: boolean }) {
  const detail = useIncomingPurchase(id);
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={t.drawerTitle} className="max-w-3xl">
      {detail.isLoading && <LoadingState />}
      {detail.isError && <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />}
      {detail.data && <DrawerBody key={detail.data.id + detail.data.status} purchase={detail.data} canManage={canManage} onDone={onClose} />}
    </Drawer>
  );
}

function DrawerBody({ purchase, canManage, onDone }: { purchase: IncomingPurchaseDetailDto; canManage: boolean; onDone: () => void }) {
  const toast = useToast();
  const items = useItems({ pageSize: 100 });
  const accept = useAcceptIncoming(purchase.id);
  const reject = useRejectIncoming(purchase.id);
  const editable = canManage && purchase.status === 'NEW';
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [originalId, setOriginalId] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState<number[]>([]);
  useEffect(() => setChoices({}), [purchase.id]);

  const options = (items.data?.data ?? []).map((item) => ({ value: item.id, label: `${item.name} · ${item.itemCd}` }));
  const unmapped = purchase.lines.filter((line) => !line.mappedItem && !choices[line.itemSeq]).map((line) => line.itemSeq);

  const submitAccept = async () => {
    if (unmapped.length) {
      setMissing(unmapped);
      return;
    }
    if (purchase.isRefund && !originalId) {
      toast.error(t.originalRequired);
      return;
    }
    try {
      await accept.mutateAsync({
        lines: Object.entries(choices).map(([itemSeq, itemId]) => ({ itemSeq: Number(itemSeq), itemId })),
        ...(purchase.isRefund ? { originalPurchaseId: originalId } : {}),
      });
      toast.success(t.accepted);
      onDone();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };
  const submitReject = async () => {
    try {
      await reject.mutateAsync(reason.trim());
      toast.success(t.rejected);
      onDone();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.columns.supplier}</dt>
          <dd className="font-medium text-slate-900">{purchase.spplrNm ?? purchase.spplrTin}</dd>
          <dd className="font-mono text-xs text-slate-500">TIN {purchase.spplrTin} · {purchase.spplrBhfId}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.columns.invoice}</dt>
          <dd className="font-mono">{purchase.spplrInvcNo}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.purchaseCode}</dt>
          <dd className="font-mono">{purchase.purchaseCode ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.columns.status}</dt>
          <dd>
            <Badge tone={STATUS_TONE[purchase.status]}>{t.statuses[purchase.status]}</Badge>
            {purchase.purchaseInvcNo !== null && <span className="ml-2 font-mono text-xs">{t.purchaseNo(purchase.purchaseInvcNo)}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.columns.total}</dt>
          <dd className="font-mono font-semibold">{formatMoney(purchase.totAmt)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">{t.vat}</dt>
          <dd className="font-mono">{formatMoney(purchase.totTaxAmt)}</dd>
        </div>
        {purchase.reason && (
          <div className="col-span-full">
            <dt className="text-xs font-semibold text-slate-500">{t.reason}</dt>
            <dd>{purchase.reason}</dd>
          </div>
        )}
      </dl>

      {purchase.isRefund && <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">{t.refundNote}</p>}
      {editable && purchase.isRefund && (
        <div>
          <label htmlFor="incoming-original" className="mb-1 block text-xs font-semibold text-slate-700">
            {t.original}
          </label>
          <SearchSelect
            id="incoming-original"
            aria-label={t.original}
            value={originalId}
            onChange={setOriginalId}
            options={purchase.originalCandidates.map((row) => ({ value: row.id, label: t.originalOption(row.purchaseNo, row.purchaseDate, formatMoney(row.totalAmount), row.spplrInvcNo) }))}
            placeholder={t.chooseOriginal}
          />
          {purchase.originalCandidates.length === 0 && <p className="mt-1 text-xs font-medium text-red-700">{t.noOriginal}</p>}
        </div>
      )}
      {editable && <p className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-slate-700">{t.mappingHelp}</p>}
      <ul aria-label={t.linesCaption} className="space-y-3">
        {purchase.lines.map((line) => {
          const fieldId = `incoming-line-${line.itemSeq}`;
          const invalid = missing.includes(line.itemSeq) && !choices[line.itemSeq] && !line.mappedItem;
          return (
            <li key={line.itemSeq} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{line.itemNm}</p>
                  <p className="font-mono text-xs text-slate-500">
                    {t.columns.supplierItem}: {line.itemCd} · {line.taxTyCd}
                  </p>
                </div>
                <p className="whitespace-nowrap text-right font-mono text-sm">
                  {formatQty(line.qty)} × {formatMoney(line.unitPrice)} = <span className="font-semibold">{formatMoney(line.totAmt)}</span>
                </p>
              </div>
              <div className="mt-3">
                {editable && !line.mappedItem ? (
                  <>
                    <label htmlFor={fieldId} className="mb-1 block text-xs font-semibold text-slate-700">
                      {t.columns.ourItem}
                    </label>
                    <SearchSelect
                      id={fieldId}
                      aria-label={t.mapLine(line.itemNm)}
                      value={choices[line.itemSeq] ?? ''}
                      onChange={(value) => setChoices((current) => ({ ...current, [line.itemSeq]: value }))}
                      options={options}
                      placeholder={t.chooseItem}
                      invalid={invalid}
                    />
                    {invalid && <p className="mt-1 text-xs font-medium text-red-700">{t.mappingRequired}</p>}
                  </>
                ) : (
                  <p className="text-sm">
                    <span className="text-xs font-semibold text-slate-700">{t.columns.ourItem}: </span>
                    {line.mappedItem ? (
                      <>
                        {line.mappedItem.name} <span className="font-mono text-xs text-slate-500">{line.mappedItem.itemCd}</span>
                      </>
                    ) : (
                      <span className="text-slate-500">{t.notMapped}</span>
                    )}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {editable && !rejecting && (
        <div className="drawer-footer flex flex-wrap justify-end gap-2">
          <Button variant="danger" onClick={() => setRejecting(true)}>
            {t.reject}
          </Button>
          <Button onClick={() => void submitAccept()} disabled={accept.isPending}>
            {accept.isPending ? t.accepting : t.accept}
          </Button>
        </div>
      )}
      {editable && rejecting && (
        <form
          className="drawer-footer space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submitReject();
          }}
        >
          <label htmlFor="incoming-reject-reason" className="text-sm font-medium text-slate-700">
            {t.reason}
          </label>
          <textarea id="incoming-reject-reason" className="field-input min-h-[72px] w-full" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={400} required minLength={3} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejecting(false)}>
              {en.common.cancel}
            </Button>
            <Button type="submit" variant="dangerSolid" disabled={reason.trim().length < 3 || reject.isPending}>
              {reject.isPending ? t.rejecting : t.confirmReject}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
