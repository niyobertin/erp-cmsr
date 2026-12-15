import { ClipboardCheck, ScanLine } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiClientError, Decimal, STOCK_COUNT_READ_PERMISSIONS, STOCK_COUNT_WRITE_PERMISSIONS, saveStockCountLinesSchema, type StockCountDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import clsx from 'clsx';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Dialog } from '../../components/ui/Popover.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { formatMoney } from '../reports/format.js';
import { useCreateCount, usePostCount, useSaveCountLines, useStockCount, useStockCounts } from './countsApi.js';
import { useWarehouses } from './api.js';
import { formatQty } from './format.js';
import { ItemSearchPicker, Pager } from './parts.js';

const t = en.stockCounts;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Inventory › Stock counts (CMSR-47): open a count, scan or type quantities, review variance value, post. */
export function StockCountsPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const canWrite = usePermission(STOCK_COUNT_WRITE_PERMISSIONS);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const rows = useStockCounts(page);
  const create = useCreateCount();

  return (
    <Can permission={STOCK_COUNT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<ClipboardCheck className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canWrite && activeBranchId ? (
              <Button size="lg" icon={<ClipboardCheck className="h-5 w-5" />} onClick={() => setCreating(true)}>
                {t.create}
              </Button>
            ) : undefined
          }
        />
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden p-2">
            {rows.isLoading && <LoadingState />}
            {rows.isError && <ErrorState message={rows.error.message} onRetry={() => void rows.refetch()} />}
            {rows.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {rows.data && rows.data.data.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <caption className="sr-only">{t.title}</caption>
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.no}</th>
                      <th scope="col" className="px-4 py-3">{t.columns.warehouse}</th>
                      <th scope="col" className="px-4 py-3 text-right">{t.columns.items}</th>
                      <th scope="col" className="px-4 py-3 text-right">{t.columns.variance}</th>
                      <th scope="col" className="px-4 py-3">{t.columns.status}</th>
                      <th scope="col" className="px-4 py-3">{t.columns.date}</th>
                      <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.data.data.map((row: StockCountDto) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">#{row.countNo}</td>
                        <td className="px-4 py-3">{row.warehouseName}</td>
                        <td className="px-4 py-3 text-right font-mono">{t.itemsCounted(row.countedCount, row.lineCount)}</td>
                        <td className={clsx('px-4 py-3 text-right font-mono', new Decimal(row.varianceValue).isNegative() && 'text-red-600')}>{formatMoney(row.varianceValue)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={row.status === 'OPEN' ? 'amber' : 'green'}>{t.statuses[row.status]}</Badge>
                        </td>
                        <td className="px-4 py-3">{row.createdAt.slice(0, 10)}</td>
                        <td className="px-4 py-3 text-right">
                          <RowMenu label={en.common.actions} items={[{ label: row.status === 'OPEN' && canWrite ? t.open : t.view, onSelect: () => setOpenId(row.id) }]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pager page={page} pageSize={25} total={rows.data.total} onPage={setPage} />
              </div>
            )}
          </Card>
        )}
      </div>
      {creating && (
        <NewCountDialog
          pending={create.isPending}
          onClose={() => setCreating(false)}
          onCreate={async (input) => {
            const made = await create.mutateAsync(input);
            toast.success(t.created(made.countNo));
            setCreating(false);
            setOpenId(made.id);
          }}
        />
      )}
      <CountDialog id={openId} canWrite={canWrite} onClose={() => setOpenId(null)} />
    </Can>
  );
}

function NewCountDialog({ pending, onClose, onCreate }: { pending: boolean; onClose: () => void; onCreate: (input: { warehouseId?: string; note?: string }) => Promise<void> }) {
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await onCreate({ warehouseId: warehouseId || undefined, note: note || undefined });
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  return (
    <Dialog open onClose={onClose} title={t.create} className="max-w-md">
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
        {(warehouses.data?.length ?? 0) > 1 && (
          <Field label={en.inventory.common.warehouse}>
            <select className="field-input" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              <option value="">{en.transfers.receiveDialog.defaultWarehouse}</option>
              {warehouses.data?.filter((w) => w.active).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t.note}>
          <input className="field-input" maxLength={400} placeholder={t.notePlaceholder} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {error && <ErrorState message={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? t.creating : t.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The counting screen: scan to add 1, type a quantity, review the variance, post. */
function CountDialog({ id, canWrite, onClose }: { id: string | null; canWrite: boolean; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [filter, setFilter] = useState('');
  const detail = useStockCount(id, filter);
  const save = useSaveCountLines();
  const post = usePostCount();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<{ itemId: string; itemName: string }[]>([]);
  const [scan, setScan] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setEdits({});
    setAdded([]);
    setFilter('');
    setNotice(null);
    setError(null);
  }, [id]);

  const count = detail.data;
  const open = count?.status === 'OPEN' && canWrite;
  const lines = useMemo(() => {
    const known = new Set((count?.lines ?? []).map((line) => line.itemId));
    const extra = added.filter((row) => !known.has(row.itemId)).map((row) => ({ itemId: row.itemId, itemCd: '', itemName: row.itemName, barcode: null, systemQty: '0.000', countedQty: null, expectedQty: '0.000', difference: null, unitCost: '0.00', varianceValue: null }));
    return [...(count?.lines ?? []), ...extra];
  }, [count?.lines, added]);
  const shown = (itemId: string, saved: string | null) => (edits[itemId] !== undefined ? edits[itemId]! : saved === null ? '' : new Decimal(saved).toString());
  const dirty = Object.entries(edits).filter(([, value]) => value.trim() !== '');

  const onScan = (event: FormEvent) => {
    event.preventDefault();
    const code = scan.trim();
    setScan('');
    if (!code) return;
    const line = lines.find((row) => row.barcode === code || row.itemCd === code);
    if (!line) {
      setNotice(t.detail.scanMissing(code));
      return;
    }
    setNotice(null);
    setEdits((current) => ({ ...current, [line.itemId]: new Decimal(shown(line.itemId, line.countedQty) || 0).plus(1).toString() }));
  };

  const saveEdits = async (): Promise<boolean> => {
    if (!id || dirty.length === 0) return true;
    const parsed = saveStockCountLinesSchema.safeParse({ lines: dirty.map(([itemId, countedQty]) => ({ itemId, countedQty })) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? en.common.error);
      return false;
    }
    try {
      await save.mutateAsync({ id, ...parsed.data });
      setEdits({});
      setAdded([]);
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    }
  };

  const onSave = async () => {
    setError(null);
    if (await saveEdits()) toast.success(t.detail.saved);
  };

  const onPost = async () => {
    if (!id || !count) return;
    setError(null);
    if (!(await saveEdits())) return;
    const fresh = (await detail.refetch()).data ?? count;
    const ok = await confirm({ title: t.detail.confirmTitle, message: t.detail.confirmMessage(fresh.countedCount, formatMoney(fresh.varianceValue)), confirmLabel: t.detail.post });
    if (!ok) return;
    try {
      const done = await post.mutateAsync(id);
      toast.success(t.detail.posted(done.sarNos.length));
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <Dialog open={id !== null} onClose={onClose} title={count ? t.detail.title(count.countNo) : undefined} className="max-w-5xl">
      <div className="space-y-4 p-5">
        {detail.isLoading && <LoadingState />}
        {detail.isError && <ErrorState message={detail.error.message} />}
        {count && (
          <>
            <p className="text-sm text-slate-600">
              {count.warehouseName} · <Badge tone={count.status === 'OPEN' ? 'amber' : 'green'}>{t.statuses[count.status]}</Badge> · {t.detail.summary(count.countedCount, count.lineCount, formatMoney(count.varianceValue))}
              {count.note ? ` · ${count.note}` : ''}
            </p>
            {count.status === 'POSTED' && count.sarNos.length > 0 && (
              <p className="text-xs text-slate-500">
                {t.detail.sarNos}: {count.sarNos.map((no) => `#${no}`).join(', ')}
              </p>
            )}
            {open && (
              <div className="grid gap-3 sm:grid-cols-2">
                <form onSubmit={onScan}>
                  <Field label={t.detail.scan} hint={t.detail.scanHint}>
                    <span className="relative block">
                      <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                      <input className="field-input pl-9" value={scan} onChange={(event) => setScan(event.target.value)} autoComplete="off" />
                    </span>
                  </Field>
                </form>
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-label">{t.detail.addItem}</span>
                  <ItemSearchPicker
                    placeholder={t.detail.addItem}
                    exclude={lines.map((line) => line.itemId)}
                    onPick={(item) => {
                      setAdded((current) => [...current, { itemId: item.id, itemName: item.name }]);
                      setEdits((current) => ({ ...current, [item.id]: '0' }));
                    }}
                  />
                </div>
              </div>
            )}
            {notice && (
              <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
                {notice}
              </p>
            )}
            <input className="field-input w-64" aria-label={t.detail.filter} placeholder={t.detail.filter} value={filter} onChange={(event) => setFilter(event.target.value)} />
            <div className="max-h-[48vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="sticky top-0">
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th scope="col" className="px-3 py-2">{t.detail.item}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t.detail.system}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t.detail.expected}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t.detail.counted}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t.detail.difference}</th>
                    <th scope="col" className="px-3 py-2 text-right">{t.detail.value}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                        {t.detail.none}
                      </td>
                    </tr>
                  )}
                  {lines.map((line) => {
                    const typed = edits[line.itemId];
                    const counted = typed !== undefined && typed.trim() !== '' ? typed : line.countedQty;
                    const difference = counted === null || counted === undefined ? null : new Decimal(counted).minus(line.expectedQty);
                    return (
                      <tr key={line.itemId} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2">
                          <span className="block font-medium text-slate-800">{line.itemName}</span>
                          <span className="text-xs text-slate-500">{line.itemCd}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatQty(line.systemQty)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatQty(line.expectedQty)}</td>
                        <td className="px-3 py-2 text-right">
                          {open ? (
                            <input
                              aria-label={`${t.detail.counted} ${line.itemName}`}
                              className="field-input w-28 text-right font-mono"
                              type="number"
                              min="0"
                              step="0.001"
                              value={shown(line.itemId, line.countedQty)}
                              onChange={(event) => setEdits({ ...edits, [line.itemId]: event.target.value })}
                            />
                          ) : (
                            <span className="font-mono">{line.countedQty === null ? '—' : formatQty(line.countedQty)}</span>
                          )}
                        </td>
                        <td className={clsx('px-3 py-2 text-right font-mono', difference?.isNegative() && 'font-semibold text-red-600', difference?.greaterThan(0) && 'font-semibold text-emerald-700')}>
                          {difference === null ? t.detail.uncounted : formatQty(difference.toFixed(3))}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{difference === null ? '—' : formatMoney(difference.times(line.unitCost).toFixed(2))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {error && <ErrorState message={error} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t.detail.close}
              </Button>
              {open && (
                <>
                  <Button variant="secondary" onClick={() => void onSave()} disabled={save.isPending || dirty.length === 0}>
                    {save.isPending ? t.detail.saving : t.detail.save}
                  </Button>
                  <Button onClick={() => void onPost()} disabled={post.isPending || save.isPending || (count.countedCount === 0 && dirty.length === 0)}>
                    {post.isPending ? t.detail.posting : t.detail.post}
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
