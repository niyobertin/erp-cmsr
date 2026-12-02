import clsx from 'clsx';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Info, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CODE_CLASSES, STOCK_READ_PERMISSIONS, STOCK_SOURCE_TYPES, type ItemDto, type StockMovementDto } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useRraCodes } from '../rra/api.js';
import { useStockMovement, useStockMovements } from './api.js';
import { formatAmount, formatDateTime, formatQty, useStockTypeNames } from './format.js';
import { ItemSearchPicker, Pager, SyncBadge } from './parts.js';

const t = en.inventory.movements;
const PAGE_SIZE = 25;

/** Page that shows the document behind a movement, where one exists yet. */
const SOURCE_PAGES: Partial<Record<string, string>> = {
  ADJUSTMENT: '/inventory/adjustments',
  PROCESSING: '/inventory/processing',
};

/** Inventory > Stock movements (CMSR-43): the ledger with filters, RRA status and a detail drawer. */
export function StockMovementsPage() {
  const { activeBranchId } = useAuth();
  const [item, setItem] = useState<ItemDto | null>(null);
  const [sarTyCd, setSarTyCd] = useState('');
  const [sourceType, setSourceType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const typeName = useStockTypeNames();
  const types = useRraCodes(CODE_CLASSES.STOCK_IO_TYPE, true);
  useEffect(() => setPage(1), [item, sarTyCd, sourceType, from, to]);

  const movements = useStockMovements({
    itemId: item?.id,
    sarTyCd: sarTyCd || undefined,
    sourceType: sourceType || undefined,
    from: from || undefined,
    to: to || undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const filtered = Boolean(item || sarTyCd || sourceType || from || to);

  return (
    <Can permission={STOCK_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<ArrowLeftRight className="h-8 w-8" />} title={t.title} description={t.intro} />
        {!activeBranchId ? (
          <EmptyState message={en.inventory.common.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
              {item ? (
                <span className="inline-flex min-w-[240px] flex-1 items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm">
                  <span className="truncate">
                    <span className="font-medium text-slate-900">{item.name}</span> <span className="font-mono text-xs text-slate-500">{item.itemCd}</span>
                  </span>
                  <button type="button" aria-label={t.clearItem} title={t.clearItem} onClick={() => setItem(null)} className="rounded p-0.5 text-slate-500 hover:bg-white">
                    <X className="h-4 w-4" />
                  </button>
                </span>
              ) : (
                <ItemSearchPicker className="min-w-[240px] flex-1" onPick={setItem} />
              )}
              <SearchSelect
                className="w-56"
                aria-label={t.columns.type}
                value={sarTyCd}
                onChange={setSarTyCd}
                options={[{ value: '', label: t.allTypes }, ...(types.data ?? []).map((code) => ({ value: code.cd, label: typeName(code.cd) }))]}
              />
              <SearchSelect
                className="w-44"
                aria-label={t.columns.source}
                value={sourceType}
                onChange={setSourceType}
                options={[{ value: '', label: t.allSources }, ...STOCK_SOURCE_TYPES.map((value) => ({ value, label: t.sources[value] ?? value }))]}
              />
              <label className="flex items-center gap-2 text-sm text-slate-600">
                {en.inventory.common.from}
                <input type="date" className="field-input w-40" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                {en.inventory.common.to}
                <input type="date" className="field-input w-40" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
              </label>
            </div>

            <div className="p-2">
              {movements.isLoading && <LoadingState />}
              {movements.isError && <ErrorState message={movements.error.message} onRetry={() => void movements.refetch()} />}
              {movements.data?.data.length === 0 && <EmptyState message={filtered ? t.emptyFiltered : t.empty} />}
              {movements.data && movements.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto transition-opacity', movements.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[960px] text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th className="rounded-l-lg px-4 py-3">{t.columns.sarNo}</th>
                        <th className="px-4 py-3">{t.columns.date}</th>
                        <th className="px-4 py-3">{t.columns.type}</th>
                        <th className="px-4 py-3">{t.columns.source}</th>
                        <th className="px-4 py-3">{t.columns.warehouse}</th>
                        <th className="px-4 py-3 text-right">{t.columns.lines}</th>
                        <th className="px-4 py-3 text-right">{t.columns.total}</th>
                        <th className="rounded-r-lg px-4 py-3">{t.columns.rra}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.data.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <button type="button" className="font-mono font-semibold text-brand-700 hover:underline" aria-label={t.open(row.sarNo)} onClick={() => setOpenId(row.id)}>
                              {row.sarNo}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDateTime(row.occurredAt)}</td>
                          <td className="px-4 py-3">
                            <TypeLabel row={row} name={typeName(row.sarTyCd)} />
                          </td>
                          <td className="px-4 py-3">
                            <SourceLink row={row} />
                          </td>
                          <td className="px-4 py-3 text-slate-600">{row.warehouseName}</td>
                          <td className="px-4 py-3 text-right">{row.lineCount}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatAmount(row.totAmt)}</td>
                          <td className="px-4 py-3">
                            <SyncBadge status={row.syncStatus} error={row.syncError} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <Pager page={page} pageSize={PAGE_SIZE} total={movements.data?.total ?? 0} onPage={setPage} />
          </Card>
        )}
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {en.inventory.common.deviceHint}
        </p>
        <MovementDrawer id={openId} onClose={() => setOpenId(null)} />
      </div>
    </Can>
  );
}

function TypeLabel({ row, name }: { row: Pick<StockMovementDto, 'direction' | 'sarTyCd'>; name: string }) {
  const incoming = row.direction === 'IN';
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {incoming ? <ArrowDownLeft className="h-4 w-4 text-emerald-600" aria-label={t.in} /> : <ArrowUpRight className="h-4 w-4 text-red-600" aria-label={t.out} />}
      <span className="text-slate-800" title={`RRA code ${row.sarTyCd}`}>{name}</span>
    </span>
  );
}

function SourceLink({ row }: { row: Pick<StockMovementDto, 'sourceType'> }) {
  const label = t.sources[row.sourceType] ?? row.sourceType;
  const to = SOURCE_PAGES[row.sourceType];
  return to ? (
    <Link to={to} className="text-brand-700 hover:underline">
      {label}
    </Link>
  ) : (
    <span>{label}</span>
  );
}

/** Detail of one movement: header, lines with the balance after each, and its RRA messages in order. */
export function MovementDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const movement = useStockMovement(id);
  const typeName = useStockTypeNames();
  const d = t.drawer;
  const row = movement.data;
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={row ? d.title(row.sarNo) : t.title} className="max-w-2xl">
      <div className="space-y-6 p-5">
        {movement.isLoading && <LoadingState />}
        {movement.isError && <ErrorState message={movement.error.message} onRetry={() => void movement.refetch()} />}
        {row && (
          <>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Detail label={en.inventory.movements.columns.type} value={<TypeLabel row={row} name={typeName(row.sarTyCd)} />} />
              <Detail label={en.inventory.common.date} value={formatDateTime(row.occurredAt)} />
              <Detail label={t.columns.source} value={<SourceLink row={row} />} />
              <Detail label={en.inventory.common.warehouse} value={row.warehouseName} />
              <Detail label={d.registration} value={d.registrationTypes[row.registrationType] ?? row.registrationType} />
              <Detail label={d.orgSarNo} value={row.orgSarNo} mono />
              {row.custTin && <Detail label={d.customer} value={`${row.custNm ?? ''} ${row.custTin}`.trim()} />}
              <Detail label={t.columns.rra} value={<SyncBadge status={row.syncStatus} error={row.syncError} />} />
            </dl>
            {(row.adjustmentReason || row.remark) && (
              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{row.adjustmentReason ? en.inventory.common.reason : d.remark}</h3>
                <p className="mt-1 text-sm text-slate-800">{row.adjustmentReason ?? row.remark}</p>
              </div>
            )}
            {row.syncStatus === 'FAILED' && row.syncError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{row.syncError}</p>}

            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">{d.lines}</h3>
              <div className="overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">{en.inventory.common.item}</th>
                      <th className="px-3 py-2 text-right">{en.inventory.common.qty}</th>
                      <th className="px-3 py-2 text-right">{d.unitPrice}</th>
                      <th className="px-3 py-2 text-center">{en.items.columns.tax}</th>
                      <th className="px-3 py-2 text-right">{d.total}</th>
                      <th className="px-3 py-2 text-right">{d.balanceAfter}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.lines.map((line) => (
                      <tr key={line.itemSeq} className="border-t border-slate-100">
                        <td className="px-3 py-2 text-slate-500">{line.itemSeq}</td>
                        <td className="max-w-[200px] px-3 py-2">
                          <span className="block truncate font-medium">{line.name}</span>
                          <span className="block font-mono text-xs text-slate-500">{line.itemCd}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
                          {formatQty(line.qty)} <span className="text-xs text-slate-500">{line.qtyUnitCd}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatAmount(line.unitPrice)}</td>
                        <td className="px-3 py-2 text-center">
                          <Badge tone="slate">{line.taxTyCd}</Badge>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{formatAmount(line.totalAmt)}</td>
                        <td className={clsx('px-3 py-2 text-right font-mono font-semibold', line.balanceAfter.startsWith('-') && 'text-red-600')}>{formatQty(line.balanceAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-4 rounded-lg bg-slate-50 px-4 py-3">
                <Detail label={d.taxable} value={formatAmount(row.totTaxblAmt)} mono />
                <Detail label={d.tax} value={formatAmount(row.totTaxAmt)} mono />
                <Detail label={d.total} value={formatAmount(row.totAmt)} mono />
              </dl>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-slate-900">{d.rraMessages}</h3>
              <p className="mb-2 text-xs text-slate-500">{d.rraOrder}</p>
              {row.outbox.length === 0 ? (
                <p className="text-sm text-slate-500">{d.noMessages}</p>
              ) : (
                <ol className="space-y-1.5">
                  {row.outbox.map((message) => (
                    <li key={message.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="font-mono text-xs text-slate-500">#{message.id}</span> <span className="font-mono">{message.endpoint}</span>
                        {message.dependsOn && <span className="ml-2 text-xs text-slate-500">{d.dependsOn(message.dependsOn)}</span>}
                        {message.lastError && message.status !== 'SENT' && <span className="block truncate text-xs text-red-600">{message.lastResultCd ? `[${message.lastResultCd}] ` : ''}{message.lastError}</span>}
                      </span>
                      <Badge tone={message.status === 'SENT' ? 'green' : message.status === 'PENDING' ? 'amber' : 'red'}>{message.status}</Badge>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
}

