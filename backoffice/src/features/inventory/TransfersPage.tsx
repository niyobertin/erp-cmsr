import clsx from 'clsx';
import { RefreshCw, Send as SendIcon, Truck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ApiClientError,
  Decimal,
  TRANSFER_READ_PERMISSIONS,
  TRANSFER_STATUSES,
  TRANSFER_WRITE_PERMISSIONS,
  createTransferSchema,
  receiveTransferSchema,
  type ItemDto,
  type StockTransferDto,
  type TransferStatus,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Dialog } from '../../components/ui/Popover.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { formatMoney } from '../reports/format.js';
import { useItemBalance, useWarehouses } from './api.js';
import { formatQty } from './format.js';
import { ItemSearchPicker, Pager } from './parts.js';
import { useCreateTransfer, useReceiveTransfer, useSyncTransfers, useTransferDestinations, useTransfers } from './transfersApi.js';

const t = en.transfers;
const PAGE_SIZE = 25;
const TONES: Record<TransferStatus, 'amber' | 'green' | 'red'> = { SENT: 'amber', RECEIVED: 'green', DISCREPANCY: 'red' };
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
const day = (iso: string) => iso.slice(0, 10);

type Tab = 'out' | 'in' | '';

/** Inventory › Transfers (CMSR-46): stock sent to / received from other branches, with received-quantity differences. */
export function TransfersPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const canWrite = usePermission(TRANSFER_WRITE_PERMISSIONS);
  const [tab, setTab] = useState<Tab>('out');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<StockTransferDto | null>(null);
  const [details, setDetails] = useState<StockTransferDto | null>(null);
  const rows = useTransfers({ direction: tab || undefined, status: status || undefined, page, pageSize: PAGE_SIZE });
  const sync = useSyncTransfers();
  useEffect(() => setPage(1), [tab, status]);

  const refresh = async () => {
    try {
      const result = await sync.mutateAsync();
      toast.success(t.refreshed(result.seen));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={TRANSFER_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Truck className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canWrite && activeBranchId ? (
              <span className="flex gap-2">
                <Button variant="secondary" icon={<RefreshCw className={clsx('h-4 w-4', sync.isPending && 'animate-spin')} />} disabled={sync.isPending} onClick={() => void refresh()}>
                  {t.refresh}
                </Button>
                <Button size="lg" icon={<SendIcon className="h-5 w-5" />} onClick={() => setCreating(true)}>
                  {t.create}
                </Button>
              </span>
            ) : undefined
          }
        />
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
              <div role="tablist" aria-label={t.title} className="flex gap-1">
                {([['out', t.outgoing], ['in', t.incoming], ['', t.all]] as [Tab, string][]).map(([value, label]) => (
                  <button
                    key={value || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    onClick={() => setTab(value)}
                    className={clsx('rounded-lg px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', tab === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100')}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select className="field-input ml-auto w-44" aria-label={t.status} value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">{t.allStatuses}</option>
                {TRANSFER_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {t.statuses[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="p-2">
              {rows.isLoading && <LoadingState />}
              {rows.isError && <ErrorState message={rows.error.message} onRetry={() => void rows.refetch()} />}
              {rows.data?.data.length === 0 && <EmptyState message={t.empty[tab || 'all']} />}
              {rows.data && rows.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto', rows.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.no}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.from}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.to}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.items}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.status}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.date}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.data.map((row) => {
                        const incomingHere = row.toBranchId === activeBranchId;
                        const short = row.lines.filter((line) => line.difference !== null && new Decimal(line.difference).greaterThan(0)).length;
                        return (
                          <tr key={row.id} className={clsx('border-b border-slate-100 last:border-0', row.hasDiscrepancy && 'bg-red-50/40')}>
                            <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">#{row.sarNo}</td>
                            <td className="px-4 py-3">{row.fromBranchName}</td>
                            <td className="px-4 py-3">{row.toBranchName}</td>
                            <td className="px-4 py-3 text-right font-mono">{row.lines.length}</td>
                            <td className="px-4 py-3">
                              <Badge tone={TONES[row.status]}>{t.statuses[row.status]}</Badge>
                              {short > 0 && <span className="mt-1 block text-xs font-medium text-red-600">{t.discrepancy(short)}</span>}
                              {row.status === 'SENT' && (
                                <span className={clsx('mt-1 block text-xs', row.seenOnRraAt ? 'text-emerald-700' : 'text-slate-400')}>{row.seenOnRraAt ? t.seenOnRra : t.notSeenOnRra}</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">{day(row.createdAt)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <span className="inline-flex gap-1.5">
                                <Button size="sm" variant="secondary" onClick={() => setDetails(row)}>
                                  {t.open}
                                </Button>
                                {canWrite && incomingHere && row.status === 'SENT' && (
                                  <Button size="sm" onClick={() => setReceiving(row)}>
                                    {t.receive}
                                  </Button>
                                )}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <Pager page={page} pageSize={PAGE_SIZE} total={rows.data?.total ?? 0} onPage={setPage} />
          </Card>
        )}
        {creating && <NewTransferDialog onClose={() => setCreating(false)} />}
        <ReceiveDialog transfer={receiving} onClose={() => setReceiving(null)} />
        <DetailsDialog transfer={details} onClose={() => setDetails(null)} />
      </div>
    </Can>
  );
}

type FormLine = { item: ItemDto; qty: string };

/** One line of the send form: the item, the quantity to send and what the branch has. */
function LineRow({ line, onQty, onRemove }: { line: FormLine; onQty: (qty: string) => void; onRemove: () => void }) {
  const balance = useItemBalance(line.item, undefined);
  return (
    <div className="grid grid-cols-[1fr_110px_auto] items-center gap-2 rounded-lg border border-slate-200 p-3">
      <span>
        <span className="block truncate text-sm font-medium text-slate-800">{line.item.name}</span>
        <span className="text-xs text-slate-500">{t.form.available(balance.data ? formatQty(balance.data.qty) : '…')} {line.item.qtyUnitCd}</span>
      </span>
      <input aria-label={`${t.form.quantity} ${line.item.name}`} className="field-input text-right font-mono" type="number" min="0" step="0.001" value={line.qty} onChange={(event) => onQty(event.target.value)} />
      <button type="button" className="text-xs font-semibold text-red-600" onClick={onRemove}>
        {t.form.remove}
      </button>
    </div>
  );
}

function NewTransferDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const destinations = useTransferDestinations();
  const warehouses = useWarehouses();
  const create = useCreateTransfer();
  const [toBranchId, setToBranchId] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<FormLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!toBranchId) {
      setError(t.form.chooseDestination);
      return;
    }
    const parsed = createTransferSchema.safeParse({
      toBranchId,
      fromWarehouseId: fromWarehouseId || undefined,
      note: note || undefined,
      lines: lines.map((line) => ({ itemId: line.item.id, qty: line.qty })),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? en.common.error);
      return;
    }
    try {
      const sent = await create.mutateAsync(parsed.data);
      toast.success(t.form.sent(sent.sarNo));
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <Dialog open onClose={onClose} title={t.form.title} className="max-w-xl">
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
        {destinations.isLoading && <LoadingState />}
        {destinations.data?.length === 0 && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{t.form.noDestinations}</p>}
        <Field label={t.form.destination} required>
          <select className="field-input" value={toBranchId} onChange={(event) => setToBranchId(event.target.value)}>
            <option value="">{t.form.chooseBranch}</option>
            {destinations.data?.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} · {branch.bhfId}
              </option>
            ))}
          </select>
        </Field>
        {(warehouses.data?.length ?? 0) > 1 && (
          <Field label={t.receiveDialog.warehouse}>
            <select className="field-input" value={fromWarehouseId} onChange={(event) => setFromWarehouseId(event.target.value)}>
              <option value="">{t.receiveDialog.defaultWarehouse}</option>
              {warehouses.data?.filter((w) => w.active).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-800">{t.form.items}</h3>
          <ItemSearchPicker placeholder={t.form.addItem} exclude={lines.map((line) => line.item.id)} onPick={(item) => setLines([...lines, { item, qty: '1' }])} />
          {lines.map((line, index) => (
            <LineRow key={line.item.id} line={line} onQty={(qty) => setLines(lines.map((row, i) => (i === index ? { ...row, qty } : row)))} onRemove={() => setLines(lines.filter((_, i) => i !== index))} />
          ))}
          {lines.length === 0 && <p className="text-xs text-slate-500">{t.form.noLines}</p>}
        </div>
        <Field label={t.form.note}>
          <textarea className="field-input" rows={2} maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {error && <ErrorState message={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? t.form.sending : t.form.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ReceiveDialog({ transfer, onClose }: { transfer: StockTransferDto | null; onClose: () => void }) {
  const toast = useToast();
  const receive = useReceiveTransfer();
  const warehouses = useWarehouses();
  const [received, setReceived] = useState<Record<string, string>>({});
  const [warehouseId, setWarehouseId] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Default: everything that was sent arrived.
  useEffect(() => {
    setReceived(Object.fromEntries((transfer?.lines ?? []).map((line) => [line.itemId, line.sentQty])));
    setWarehouseId('');
    setError(null);
  }, [transfer?.id]);

  const over = (itemId: string, sent: string) => new Decimal(received[itemId] || 0).greaterThan(sent);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!transfer) return;
    setError(null);
    const parsed = receiveTransferSchema.safeParse({
      warehouseId: warehouseId || undefined,
      lines: transfer.lines.map((line) => ({ itemId: line.itemId, receivedQty: received[line.itemId] ?? '' })),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? en.common.error);
      return;
    }
    try {
      const result = await receive.mutateAsync({ id: transfer.id, ...parsed.data });
      toast.success(result.hasDiscrepancy ? t.receiveDialog.doneShort : t.receiveDialog.done);
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <Dialog open={transfer !== null} onClose={onClose} title={transfer ? t.receiveDialog.title(transfer.sarNo) : undefined} className="max-w-xl">
      {transfer && (
        <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
          <p className="text-sm text-slate-600">{t.receiveDialog.intro}</p>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                <th className="rounded-l-lg px-3 py-2">{t.detail.item}</th>
                <th className="px-3 py-2 text-right">{t.receiveDialog.sent}</th>
                <th className="px-3 py-2 text-right">{t.receiveDialog.received}</th>
                <th className="rounded-r-lg px-3 py-2 text-right">{t.receiveDialog.difference}</th>
              </tr>
            </thead>
            <tbody>
              {transfer.lines.map((line) => {
                const missing = Decimal.max(new Decimal(line.sentQty).minus(received[line.itemId] || 0), 0);
                return (
                  <tr key={line.itemId} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">
                      <span className="block font-medium text-slate-800">{line.itemName}</span>
                      <span className="text-xs text-slate-500">{t.receiveDialog.cost(formatMoney(line.unitCost))}</span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{formatQty(line.sentQty)}</td>
                    <td className="px-3 py-2 text-right">
                      <input
                        aria-label={`${t.receiveDialog.received} ${line.itemName}`}
                        className="field-input w-28 text-right font-mono"
                        type="number"
                        min="0"
                        step="0.001"
                        value={received[line.itemId] ?? ''}
                        onChange={(event) => setReceived({ ...received, [line.itemId]: event.target.value })}
                      />
                      {over(line.itemId, line.sentQty) && (
                        <span role="alert" className="block text-xs text-red-600">
                          {t.receiveDialog.moreThanSent}
                        </span>
                      )}
                    </td>
                    <td className={clsx('px-3 py-2 text-right font-mono', missing.greaterThan(0) && 'font-semibold text-red-600')}>{missing.greaterThan(0) ? formatQty(missing.toFixed(3)) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(warehouses.data?.length ?? 0) > 1 && (
            <Field label={t.receiveDialog.warehouse}>
              <select className="field-input" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                <option value="">{t.receiveDialog.defaultWarehouse}</option>
                {warehouses.data?.filter((w) => w.active).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {error && <ErrorState message={error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={receive.isPending}>
              {en.common.cancel}
            </Button>
            <Button type="submit" disabled={receive.isPending || transfer.lines.some((line) => over(line.itemId, line.sentQty))}>
              {receive.isPending ? t.receiveDialog.saving : t.receiveDialog.submit}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function DetailsDialog({ transfer, onClose }: { transfer: StockTransferDto | null; onClose: () => void }) {
  return (
    <Dialog open={transfer !== null} onClose={onClose} title={transfer ? t.detail.title(transfer.sarNo) : undefined} className="max-w-xl">
      {transfer && (
        <div className="space-y-3 p-5 text-sm">
          <p className="text-slate-600">
            {transfer.fromBranchName} → {transfer.toBranchName} · <Badge tone={TONES[transfer.status]}>{t.statuses[transfer.status]}</Badge>
          </p>
          <p className="text-xs text-slate-500">
            {t.detail.sentBy} {transfer.createdBy} · {day(transfer.createdAt)}
            {transfer.receivedBy && transfer.receivedAt ? ` · ${t.detail.receivedBy} ${transfer.receivedBy} · ${day(transfer.receivedAt)}` : ''}
          </p>
          {transfer.note && <p className="rounded-lg bg-slate-50 p-3">{transfer.note}</p>}
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                <th className="rounded-l-lg px-3 py-2" />
                <th className="px-3 py-2 text-right">{t.receiveDialog.sent}</th>
                <th className="px-3 py-2 text-right">{t.receiveDialog.received}</th>
                <th className="rounded-r-lg px-3 py-2 text-right">{t.receiveDialog.difference}</th>
              </tr>
            </thead>
            <tbody>
              {transfer.lines.map((line) => {
                const short = line.difference !== null && new Decimal(line.difference).greaterThan(0);
                return (
                  <tr key={line.itemId} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2 font-medium text-slate-800">{line.itemName}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatQty(line.sentQty)}</td>
                    <td className="px-3 py-2 text-right font-mono">{line.receivedQty === null ? '—' : formatQty(line.receivedQty)}</td>
                    <td className={clsx('px-3 py-2 text-right font-mono', short && 'font-semibold text-red-600')}>{short ? formatQty(line.difference!) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
