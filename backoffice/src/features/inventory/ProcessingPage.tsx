import clsx from 'clsx';
import { Factory, Info, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Decimal,
  PERMISSIONS,
  STOCK_READ_PERMISSIONS,
  bomUnitCost,
  createStockProcessingSchema,
  type BomLineDto,
  type ItemDto,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import {
  useBom,
  useCreateProcessing,
  useItemBalance,
  useStockMovements,
  useWarehouses,
} from './api.js';
import { formatAmount, formatDateTime, formatQty, useStockTypeNames } from './format.js';
import { ItemSearchPicker, SyncBadge } from './parts.js';
import { MovementDrawer } from './StockMovementsPage.js';

const t = en.inventory.processing;

/** Inventory > Processing (CMSR-44): produce a finished item from its bill of materials. */
export function ProcessingPage() {
  const { activeBranchId } = useAuth();
  const canAdjust = usePermission(PERMISSIONS.STOCK_ADJUST);
  const [openMovement, setOpenMovement] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formSeq, setFormSeq] = useState(0);
  const openForm = () => {
    setFormSeq((seq) => seq + 1);
    setFormOpen(true);
  };
  return (
    <Can
      permission={STOCK_READ_PERMISSIONS}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<Factory className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canAdjust &&
            activeBranchId && (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={openForm}>
                {t.newRun}
              </Button>
            )
          }
        />
        {!activeBranchId ? (
          <EmptyState message={en.inventory.common.noBranch} />
        ) : (
          <>
            {!canAdjust && <p className="text-sm text-slate-500">{t.readOnly}</p>}
            <RecentProcessing onOpen={setOpenMovement} />
          </>
        )}
        {canAdjust && activeBranchId && (
          <Drawer
            open={formOpen}
            onClose={() => setFormOpen(false)}
            title={t.newRun}
            className="max-w-2xl"
          >
            <ProcessingForm
              key={`${activeBranchId}:${formSeq}`}
              onCancel={() => setFormOpen(false)}
              onPosted={() => setFormOpen(false)}
            />
          </Drawer>
        )}
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {en.inventory.common.deviceHint}
        </p>
        <MovementDrawer id={openMovement} onClose={() => setOpenMovement(null)} />
      </div>
    </Can>
  );
}

function ProcessingForm({ onCancel, onPosted }: { onCancel: () => void; onPosted: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const create = useCreateProcessing();
  const warehouses = useWarehouses();
  const [parent, setParent] = useState<ItemDto | null>(null);
  const [qty, setQty] = useState('1');
  const [warehouseId, setWarehouseId] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const bom = useBom(parent?.id ?? null);
  const warehouse = warehouseId || warehouses.data?.find((row) => row.isDefault)?.id || '';
  const [shortItems, setShortItems] = useState<Record<string, boolean>>({});
  const validQty = /^\d{1,10}(\.\d{1,3})?$/.test(qty.trim()) && /[1-9]/.test(qty);
  const runs = validQty ? new Decimal(qty.trim()) : null;
  const components = parent && bom.data ? bom.data.components : [];
  const anyShort = Object.values(shortItems).some(Boolean);
  const unitCost = bom.data
    ? bomUnitCost(bom.data.components.map((line) => ({ qty: line.qty, costPrice: line.costPrice })))
    : null;

  const pick = (item: ItemDto) => {
    setParent(item);
    setShortItems({});
    setErrors({});
  };

  const submit = async () => {
    const parsed = createStockProcessingSchema.safeParse({
      parentItemId: parent?.id ?? '',
      qty,
      warehouseId: warehouse,
      reason,
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
        ),
      );
      return;
    }
    setErrors({});
    const ok = await confirm({
      title: t.confirmTitle,
      message: t.confirmText(formatQty(parsed.data.qty), parent!.name),
      confirmLabel: t.confirmButton,
      danger: false,
    });
    if (!ok) return;
    try {
      const result = await create.mutateAsync(parsed.data);
      toast.success(t.posted(result.consumed.sarNo, result.produced.sarNo));
      onPosted();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <div className="space-y-5 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.parent} required error={errors.parentItemId} className="sm:col-span-2">
          {parent ? (
            <span className="flex items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm">
              <span className="truncate">
                <span className="font-medium text-slate-900">{parent.name}</span>{' '}
                <span className="font-mono text-xs text-slate-500">{parent.itemCd}</span>
              </span>
              <button
                type="button"
                aria-label={en.inventory.movements.clearItem}
                onClick={() => setParent(null)}
                className="rounded p-0.5 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ) : (
            <ItemSearchPicker placeholder={t.parentPlaceholder} onPick={pick} />
          )}
        </Field>
        <Field label={t.qty} required error={errors.qty}>
          <input
            className="field-input text-right font-mono"
            inputMode="decimal"
            value={qty}
            onChange={(event) => setQty(event.target.value)}
          />
        </Field>
        <Field label={en.inventory.common.warehouse} required error={errors.warehouseId}>
          <SearchSelect
            aria-label={en.inventory.common.warehouse}
            value={warehouse}
            onChange={setWarehouseId}
            options={(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))}
          />
        </Field>
        <Field label={t.reasonOptional} error={errors.reason} className="sm:col-span-2">
          <input
            className="field-input"
            maxLength={400}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
      </div>

      {parent && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">{t.preview}</h3>
          {bom.isLoading && <LoadingState />}
          {bom.isError && (
            <ErrorState message={bom.error.message} onRetry={() => void bom.refetch()} />
          )}
          {bom.data && components.length === 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t.noBom}</p>
          )}
          {components.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-100">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                    <th className="px-3 py-2">{t.component}</th>
                    <th className="px-3 py-2 text-right">{t.perUnit}</th>
                    <th className="px-3 py-2 text-right">{t.needed}</th>
                    <th className="px-3 py-2 text-right">{t.available}</th>
                  </tr>
                </thead>
                <tbody>
                  {components.map((line) => (
                    <ComponentRow
                      key={line.componentItemId}
                      line={line}
                      runs={runs}
                      warehouseId={warehouse || undefined}
                      onShort={(short) =>
                        setShortItems((current) =>
                          current[line.componentItemId] === short
                            ? current
                            : { ...current, [line.componentItemId]: short },
                        )
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {components.length > 0 && unitCost && (
            <dl className="flex flex-wrap gap-6 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">{t.unitCost}</dt>
                <dd className="font-mono font-semibold">{formatAmount(unitCost.toFixed(2))}</dd>
              </div>
              {runs && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-500">
                    {t.producedValue}
                  </dt>
                  <dd className="font-mono font-semibold">
                    {formatAmount(
                      unitCost.times(runs).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
                    )}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {anyShort && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t.shortWarning}</p>
          )}
        </section>
      )}

      <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
        <Button variant="secondary" type="button" onClick={onCancel}>
          {en.common.cancel}
        </Button>
        <Button
          disabled={create.isPending || !parent || components.length === 0 || anyShort}
          onClick={() => void submit()}
        >
          {create.isPending ? t.posting : t.submit}
        </Button>
      </div>
    </div>
  );
}

function ComponentRow({
  line,
  runs,
  warehouseId,
  onShort,
}: {
  line: BomLineDto;
  runs: Decimal | null;
  warehouseId: string | undefined;
  onShort: (short: boolean) => void;
}) {
  const balance = useItemBalance({ id: line.componentItemId, itemCd: line.itemCd }, warehouseId);
  const available = balance.data?.qty ?? (balance.isSuccess ? '0.000' : null);
  const needed = runs
    ? new Decimal(line.qty).times(runs).toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
    : null;
  const short = Boolean(needed && available !== null && needed.greaterThan(available));
  // The parent keeps the same state object when nothing changed, so this never loops.
  useEffect(() => onShort(short), [short, onShort]);
  return (
    <tr className={clsx('border-t border-slate-100', short && 'bg-red-50/60')}>
      <td className="max-w-[240px] px-3 py-2">
        <span className="block truncate font-medium">{line.name}</span>
        <span className="block font-mono text-xs text-slate-500">{line.itemCd}</span>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
        {formatQty(line.qty)} <span className="text-xs text-slate-500">{line.qtyUnitCd}</span>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-semibold">
        {needed ? formatQty(needed.toFixed(3)) : '—'}
      </td>
      <td
        className={clsx(
          'whitespace-nowrap px-3 py-2 text-right font-mono',
          short ? 'font-semibold text-red-600' : 'text-slate-900',
        )}
      >
        {available === null ? '…' : formatQty(available)}
        {short && <span className="block text-xs font-normal">{t.short}</span>}
      </td>
    </tr>
  );
}

function RecentProcessing({ onOpen }: { onOpen: (movementId: string) => void }) {
  const typeName = useStockTypeNames();
  const recent = useStockMovements({ sourceType: 'PROCESSING', page: 1, pageSize: 10 });
  return (
    <Card className="overflow-hidden">
      <h2 className="border-b border-slate-100 p-4 text-base font-semibold text-slate-900">
        {t.recent}
      </h2>
      <div className="p-2">
        {recent.isLoading && <LoadingState />}
        {recent.isError && (
          <ErrorState message={recent.error.message} onRetry={() => void recent.refetch()} />
        )}
        {recent.data?.data.length === 0 && <EmptyState message={t.emptyRecent} />}
        {recent.data && recent.data.data.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                <th className="rounded-l-lg px-4 py-3">{en.inventory.movements.columns.sarNo}</th>
                <th className="px-4 py-3">{en.inventory.movements.columns.date}</th>
                <th className="px-4 py-3">{en.inventory.movements.columns.type}</th>
                <th className="px-4 py-3">{en.inventory.common.reason}</th>
                <th className="px-4 py-3 text-right">{en.inventory.movements.columns.total}</th>
                <th className="rounded-r-lg px-4 py-3">{en.inventory.movements.columns.rra}</th>
              </tr>
            </thead>
            <tbody>
              {recent.data.data.map((row) => (
                <tr key={row.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="font-mono font-semibold text-brand-700 hover:underline"
                      aria-label={en.inventory.movements.open(row.sarNo)}
                      onClick={() => onOpen(row.id)}
                    >
                      {row.sarNo}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                    {formatDateTime(row.occurredAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span title={`RRA code ${row.sarTyCd}`}>{typeName(row.sarTyCd)}</span>
                  </td>
                  <td className="max-w-[280px] truncate px-4 py-3 text-slate-700">{row.remark}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                    {formatAmount(row.totAmt)}
                  </td>
                  <td className="px-4 py-3">
                    <SyncBadge status={row.syncStatus} error={row.syncError} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
