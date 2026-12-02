import { zodResolver } from '@hookform/resolvers/zod';
import clsx from 'clsx';
import { ClipboardEdit, Info, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import {
  ADJUSTMENT_SAR_TYPES,
  Decimal,
  PERMISSIONS,
  STOCK_READ_PERMISSIONS,
  createStockAdjustmentSchema,
  stockDirection,
  type CreateStockAdjustment,
  type ItemDto,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Badge,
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
import { useCreateAdjustment, useItemBalance, useStockAdjustments, useWarehouses } from './api.js';
import { formatAmount, formatDateTime, formatQty, useStockTypeNames } from './format.js';
import { ItemSearchPicker, Pager, SyncBadge } from './parts.js';
import { MovementDrawer } from './StockMovementsPage.js';

const t = en.inventory.adjustments;
const PAGE_SIZE = 10;

type Picked = Pick<ItemDto, 'id' | 'itemCd' | 'name' | 'qtyUnitCd'>;
type FormValues = CreateStockAdjustment;

/** Inventory > Adjustments (CMSR-44): adjust in (06), adjust out (16) or discard (15) with a reason; history below. */
export function AdjustmentsPage() {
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
          icon={<ClipboardEdit className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canAdjust &&
            activeBranchId && (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={openForm}>
                {t.newAdjustment}
              </Button>
            )
          }
        />
        {!activeBranchId ? (
          <EmptyState message={en.inventory.common.noBranch} />
        ) : (
          <>
            {!canAdjust && <p className="text-sm text-slate-500">{t.readOnly}</p>}
            <AdjustmentHistory onOpen={setOpenMovement} />
          </>
        )}
        {canAdjust && activeBranchId && (
          <Drawer
            open={formOpen}
            onClose={() => setFormOpen(false)}
            title={t.newAdjustment}
            className="max-w-2xl"
          >
            <AdjustmentForm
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

function AdjustmentForm({ onCancel, onPosted }: { onCancel: () => void; onPosted: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const create = useCreateAdjustment();
  const warehouses = useWarehouses();
  const typeName = useStockTypeNames();
  const [picked, setPicked] = useState<Record<string, Picked>>({});
  const form = useForm<FormValues>({
    resolver: zodResolver(createStockAdjustmentSchema),
    defaultValues: { sarTyCd: '16', warehouseId: '', reason: '', lines: [] },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
  const sarTyCd = useWatch({ control: form.control, name: 'sarTyCd' });
  const warehouseId = useWatch({ control: form.control, name: 'warehouseId' }) || undefined;
  const lines = useWatch({ control: form.control, name: 'lines' });
  const outgoing = stockDirection(sarTyCd) === 'OUT';

  useEffect(() => {
    const fallback = warehouses.data?.find((row) => row.isDefault)?.id;
    if (fallback && !form.getValues('warehouseId')) form.setValue('warehouseId', fallback);
  }, [warehouses.data, form]);

  const addItem = (item: ItemDto) => {
    setPicked((current) => ({ ...current, [item.id]: item }));
    append({ itemId: item.id, qty: '' });
  };

  const submit = form.handleSubmit(async (values) => {
    const ok = await confirm({
      title: t.confirmTitle,
      message: t.confirmText(
        values.lines.length,
        typeName(values.sarTyCd),
      ),
      confirmLabel: t.confirmButton,
      danger: outgoing,
    });
    if (!ok) return;
    try {
      const saved = await create.mutateAsync(values);
      toast.success(t.posted(saved.sarNo));
      onPosted();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  });

  const errors = form.formState.errors;
  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-5 p-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.type} required hint={t.typeHint} error={errors.sarTyCd?.message}>
          <Controller
            control={form.control}
            name="sarTyCd"
            render={({ field }) => (
              <SearchSelect
                aria-label={t.type}
                value={field.value}
                onChange={field.onChange}
                options={ADJUSTMENT_SAR_TYPES.map((cd) => ({
                  value: cd,
                  label: typeName(cd),
                }))}
              />
            )}
          />
        </Field>
        <Field label={en.inventory.common.warehouse} required error={errors.warehouseId?.message}>
          <Controller
            control={form.control}
            name="warehouseId"
            render={({ field }) => (
              <SearchSelect
                aria-label={en.inventory.common.warehouse}
                value={field.value ?? ''}
                onChange={field.onChange}
                options={(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))}
              />
            )}
          />
        </Field>
        <Field
          label={en.inventory.common.reason}
          required
          hint={t.reasonHint}
          error={errors.reason?.message}
          className="sm:col-span-2"
        >
          <input
            className="field-input"
            placeholder={t.reasonPlaceholder}
            maxLength={400}
            {...form.register('reason')}
          />
        </Field>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">{t.lines}</h3>
        <ItemSearchPicker onPick={addItem} exclude={lines.map((line) => line.itemId)} />
        {errors.lines?.message && <p className="text-xs text-red-600">{errors.lines.message}</p>}
        {fields.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
            {t.addItemHint}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-100">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                  <th className="px-3 py-2">{en.inventory.common.item}</th>
                  <th className="px-3 py-2 text-right">{t.current}</th>
                  <th className="w-32 px-3 py-2">{en.inventory.common.qty}</th>
                  <th className="px-3 py-2 text-right">{t.resulting}</th>
                  <th className="w-12 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {fields.map((field, index) => (
                  <AdjustmentLine
                    key={field.id}
                    item={picked[field.itemId]!}
                    warehouseId={warehouseId}
                    outgoing={outgoing}
                    qty={lines[index]?.qty ?? ''}
                    error={errors.lines?.[index]?.qty?.message}
                    register={form.register(`lines.${index}.qty`)}
                    onRemove={() => remove(index)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
        <Button variant="secondary" type="button" onClick={onCancel}>
          {en.common.cancel}
        </Button>
        <Button type="submit" disabled={create.isPending || fields.length === 0}>
          {create.isPending ? t.posting : t.submit}
        </Button>
      </div>
    </form>
  );
}

function AdjustmentLine({
  item,
  warehouseId,
  outgoing,
  qty,
  error,
  register,
  onRemove,
}: {
  item: Picked;
  warehouseId: string | undefined;
  outgoing: boolean;
  qty: string;
  error?: string;
  register: ReturnType<ReturnType<typeof useForm<FormValues>>['register']>;
  onRemove: () => void;
}) {
  const balance = useItemBalance(item, warehouseId);
  const current = balance.data?.qty ?? (balance.isSuccess ? '0.000' : null);
  let resulting: string | null = null;
  if (current !== null && /^\d+(\.\d{1,3})?$/.test(qty.trim())) {
    const change = new Decimal(qty.trim());
    resulting = (
      outgoing ? new Decimal(current).minus(change) : new Decimal(current).plus(change)
    ).toFixed(3);
  }
  const negative = resulting?.startsWith('-') ?? false;
  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="max-w-[260px] px-3 py-2">
        <span className="block truncate font-medium text-slate-900">{item.name}</span>
        <span className="block font-mono text-xs text-slate-500">{item.itemCd}</span>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
        {current === null ? '…' : formatQty(current)}{' '}
        <span className="text-xs text-slate-500">{item.qtyUnitCd}</span>
      </td>
      <td className="px-3 py-2">
        <input
          className={clsx('field-input text-right font-mono', error && 'border-red-400')}
          inputMode="decimal"
          aria-label={`${en.inventory.common.qty}: ${item.name}`}
          {...register}
        />
        {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
      </td>
      <td
        className={clsx(
          'whitespace-nowrap px-3 py-2 text-right font-mono font-semibold',
          negative ? 'text-red-600' : 'text-slate-900',
        )}
      >
        {resulting === null ? '—' : formatQty(resulting)}
        {negative && <span className="block text-xs font-normal">{t.wouldBeNegative}</span>}
      </td>
      <td className="px-3 py-2">
        <button
          type="button"
          aria-label={t.remove(item.name)}
          title={t.remove(item.name)}
          onClick={onRemove}
          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </td>
    </tr>
  );
}

function AdjustmentHistory({ onOpen }: { onOpen: (movementId: string) => void }) {
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const typeName = useStockTypeNames();
  useEffect(() => setPage(1), [type]);
  const history = useStockAdjustments({ type: type || undefined, page, pageSize: PAGE_SIZE });
  const c = t.columns;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
        <h2 className="text-base font-semibold text-slate-900">{t.history}</h2>
        <SearchSelect
          className="w-56"
          aria-label={c.type}
          value={type}
          onChange={setType}
          options={[
            { value: '', label: t.allTypes },
            ...ADJUSTMENT_SAR_TYPES.map((cd) => ({ value: cd, label: typeName(cd) })),
          ]}
        />
      </div>
      <div className="p-2">
        {history.isLoading && <LoadingState />}
        {history.isError && (
          <ErrorState message={history.error.message} onRetry={() => void history.refetch()} />
        )}
        {history.data?.data.length === 0 && <EmptyState message={t.emptyHistory} />}
        {history.data && history.data.data.length > 0 && (
          <div
            className={clsx(
              'overflow-x-auto transition-opacity',
              history.isPlaceholderData && 'opacity-60',
            )}
          >
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                  <th className="rounded-l-lg px-4 py-3">{c.sarNo}</th>
                  <th className="px-4 py-3">{c.date}</th>
                  <th className="px-4 py-3">{c.type}</th>
                  <th className="px-4 py-3">{c.items}</th>
                  <th className="px-4 py-3">{c.reason}</th>
                  <th className="px-4 py-3">{c.by}</th>
                  <th className="px-4 py-3 text-right">{c.total}</th>
                  <th className="rounded-r-lg px-4 py-3">{c.rra}</th>
                </tr>
              </thead>
              <tbody>
                {history.data.data.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="font-mono font-semibold text-brand-700 hover:underline"
                        aria-label={en.inventory.movements.open(row.sarNo)}
                        onClick={() => onOpen(row.movementId)}
                      >
                        {row.sarNo}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge
                        tone={
                          row.sarTyCd === '06' ? 'green' : row.sarTyCd === '15' ? 'red' : 'amber'
                        }
                      >
                        {typeName(row.sarTyCd)}
                      </Badge>
                    </td>
                    <td className="max-w-[240px] px-4 py-3">
                      {row.lines.map((line) => (
                        <span key={line.itemId} className="block truncate">
                          {line.name}{' '}
                          <span className="font-mono text-xs text-slate-500">
                            × {formatQty(line.qty)}
                          </span>
                        </span>
                      ))}
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-slate-700">
                      <span className="line-clamp-2">{row.reason}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.createdByName ?? '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      {formatAmount(row.totAmt)}
                    </td>
                    <td className="px-4 py-3">
                      <SyncBadge status={row.syncStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pager page={page} pageSize={PAGE_SIZE} total={history.data?.total ?? 0} onPage={setPage} />
    </Card>
  );
}
