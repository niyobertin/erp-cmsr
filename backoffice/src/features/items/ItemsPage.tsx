import clsx from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Info,
  Package,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ITEM_READ_PERMISSIONS,
  PERMISSIONS,
  PRODUCT_TYPES,
  type ItemDto,
  type ItemSyncStatus,
  type ProductType,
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
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useItems, useResyncFailedItems, useResyncItem, useSetItemActive } from './api.js';
import { CategorySelect } from '../categories/CategorySelect.js';
import { ItemDetailsDialog } from './ItemDetailsDialog.js';
import { ItemFormDialog } from './ItemFormDialog.js';
import { formatAmount } from './format.js';

const t = en.items;
const PAGE_SIZE = 25;
type Status = '' | 'active' | 'inactive';

const SYNC_TONES: Record<ItemSyncStatus, 'amber' | 'green' | 'red'> = {
  PENDING: 'amber',
  SENT: 'green',
  FAILED: 'red',
};

/** Catalogue > Items (CMSR-34): search, filters and the item form. */
export function ItemsPage() {
  const canManage = usePermission(PERMISSIONS.ITEMS_MANAGE);
  const [search, setSearch] = useState('');
  const [type, setType] = useState<'' | ProductType>('');
  const [status, setStatus] = useState<Status>('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<
    | { kind: 'form'; item: ItemDto | null; seq: number }
    | { kind: 'details'; item: ItemDto; seq: number }
    | null
  >(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const toast = useToast();
  const confirm = useConfirm();
  const setActive = useSetItemActive();
  const resync = useResyncItem();
  const resyncFailed = useResyncFailedItems();

  useEffect(() => setPage(1), [debouncedSearch, type, status, categoryId]);

  const items = useItems({
    page,
    pageSize: PAGE_SIZE,
    q: debouncedSearch || undefined,
    type: type || undefined,
    categoryId: categoryId || undefined,
    active: status === '' ? undefined : status === 'active',
  });
  const filtered = Boolean(debouncedSearch || type || status || categoryId);
  const total = items.data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  const openForm = (item: ItemDto | null) => {
    setDialog({ kind: 'form', item, seq: (dialog?.seq ?? 0) + 1 });
    setDialogOpen(true);
  };
  const openDetails = (item: ItemDto) => {
    setDialog({ kind: 'details', item, seq: (dialog?.seq ?? 0) + 1 });
    setDialogOpen(true);
  };

  const toggleActive = async (item: ItemDto) => {
    if (item.active) {
      const ok = await confirm({
        title: t.deactivateConfirm.title,
        message: t.deactivateConfirm.text(item.name),
        confirmLabel: t.deactivateConfirm.button,
      });
      if (!ok) return;
    }
    try {
      const saved = await setActive.mutateAsync({ id: item.id, active: !item.active });
      toast.success(saved.active ? t.activated(saved.itemCd) : t.deactivated(saved.itemCd));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  const sendAgain = async (item: ItemDto) => {
    const ok = await confirm({
      title: t.resyncConfirm.title,
      message: t.resyncConfirm.text(item.name, item.itemCd),
      confirmLabel: t.resyncConfirm.button,
      danger: false,
    });
    if (!ok) return;
    try {
      const saved = await resync.mutateAsync(item.id);
      toast.success(t.resynced(saved.itemCd));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  const sendFailedAgain = async () => {
    const ok = await confirm({
      title: t.resyncFailedConfirm.title,
      message: t.resyncFailedConfirm.text,
      confirmLabel: t.resyncFailedConfirm.button,
      danger: false,
    });
    if (!ok) return;
    try {
      const result = await resyncFailed.mutateAsync();
      toast.success(t.resyncedFailed(result.queued, result.skipped));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={ITEM_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Package className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canManage && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="lg"
                  variant="secondary"
                  icon={
                    <RefreshCw
                      className={clsx('h-5 w-5', resyncFailed.isPending && 'animate-spin')}
                    />
                  }
                  disabled={resyncFailed.isPending}
                  onClick={() => void sendFailedAgain()}
                >
                  {t.resyncFailed}
                </Button>
                <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => openForm(null)}>
                  {t.newItem}
                </Button>
              </div>
            )
          }
        />
        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <label className="relative min-w-[240px] flex-1">
              <span className="sr-only">{t.search}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                className="field-input pl-9"
                placeholder={t.search}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <SearchSelect
              className="w-48"
              aria-label={t.columns.type}
              value={type}
              onChange={(next) => setType(next as '' | ProductType)}
              options={[
                { value: '', label: t.allTypes },
                ...PRODUCT_TYPES.map((value) => ({ value, label: t.types[value] })),
              ]}
            />
            <CategorySelect
              className="w-56"
              value={categoryId}
              onChange={setCategoryId}
              emptyLabel={en.categories.all}
            />
            <SearchSelect
              className="w-40"
              aria-label={t.columns.status}
              value={status}
              onChange={(next) => setStatus(next as Status)}
              options={[
                { value: '', label: t.allStatuses },
                { value: 'active', label: t.statuses.active },
                { value: 'inactive', label: t.statuses.inactive },
              ]}
            />
          </div>

          <div className="p-2">
            {items.isLoading && <LoadingState />}
            {items.isError && (
              <ErrorState message={items.error.message} onRetry={() => void items.refetch()} />
            )}
            {items.data?.data.length === 0 && (
              <EmptyState message={filtered ? t.emptyFiltered : t.empty} />
            )}
            {items.data && items.data.data.length > 0 && (
              <div
                className={clsx(
                  'overflow-x-auto transition-opacity',
                  items.isPlaceholderData && 'opacity-60',
                )}
              >
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.columns.itemCd}</th>
                      <th className="px-4 py-3">{t.columns.name}</th>
                      <th className="px-4 py-3">{t.columns.type}</th>
                      <th className="px-4 py-3 text-center">{t.columns.tax}</th>
                      <th className="px-4 py-3 text-right">{t.columns.price}</th>
                      <th className="px-4 py-3">{t.columns.rra}</th>
                      <th className="px-4 py-3">{t.columns.status}</th>
                      <th className="rounded-r-lg px-4 py-3 text-center">{t.columns.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.data.data.map((item) => (
                      <tr
                        key={item.id}
                        className={clsx(
                          'border-b border-slate-100 last:border-0',
                          !item.active && 'text-slate-400',
                        )}
                      >
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700">
                          {item.itemCd}
                        </td>
                        <td className="max-w-[280px] px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openDetails(item)}
                            className={clsx(
                              'block max-w-full truncate text-left font-medium hover:text-brand-600 hover:underline',
                              item.active ? 'text-slate-900' : 'text-slate-500',
                            )}
                          >
                            {item.name}
                          </button>
                          {item.barcode && (
                            <span className="block truncate font-mono text-xs text-slate-500">
                              {item.barcode}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">{t.types[item.itemTyCd]}</td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone="slate">{item.taxTyCd}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                          {formatAmount(item.defaultPrice)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            title={
                              item.syncStatus === 'FAILED' && item.syncError
                                ? t.syncFailedHint(item.syncError)
                                : t.syncHint[item.syncStatus]
                            }
                            className="inline-flex whitespace-nowrap"
                          >
                            <Badge tone={SYNC_TONES[item.syncStatus]}>
                              {t.sync[item.syncStatus]}
                            </Badge>
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={item.active ? 'green' : 'slate'}>
                            {item.active ? t.statuses.active : t.statuses.inactive}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex justify-center gap-1.5">
                            <RowAction
                              label={`${t.actions.view}: ${item.itemCd}`}
                              onClick={() => openDetails(item)}
                            >
                              <Eye className="h-4 w-4" />
                            </RowAction>
                            {canManage && (
                              <>
                                <RowAction
                                  label={`${t.actions.edit}: ${item.itemCd}`}
                                  onClick={() => openForm(item)}
                                >
                                  <Pencil className="h-4 w-4" />
                                </RowAction>
                                <RowAction
                                  label={`${item.active ? t.actions.deactivate : t.actions.activate}: ${item.itemCd}`}
                                  disabled={setActive.isPending}
                                  onClick={() => void toggleActive(item)}
                                >
                                  {item.active ? (
                                    <PowerOff className="h-4 w-4" />
                                  ) : (
                                    <Power className="h-4 w-4" />
                                  )}
                                </RowAction>
                                {item.syncStatus !== 'SENT' && (
                                  <RowAction
                                    label={`${t.actions.resync}: ${item.itemCd}`}
                                    disabled={resync.isPending}
                                    onClick={() => void sendAgain(item)}
                                  >
                                    <RefreshCw className="h-4 w-4" />
                                  </RowAction>
                                )}
                              </>
                            )}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {total > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{t.page(from, to, total)}</span>
              <span className="flex gap-1.5">
                <RowAction
                  label={t.previous}
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </RowAction>
                <RowAction
                  label={t.next}
                  disabled={to >= total}
                  onClick={() => setPage((value) => value + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </RowAction>
              </span>
            </div>
          )}
        </Card>

        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {t.rraNote}
        </p>

        {dialog?.kind === 'details' && (
          <ItemDetailsDialog
            key={dialog.seq}
            open={dialogOpen}
            item={dialog.item}
            canManage={canManage}
            onClose={() => setDialogOpen(false)}
            onEdit={() => openForm(dialog.item)}
          />
        )}
        {dialog?.kind === 'form' && (
          <ItemFormDialog
            key={dialog.seq}
            open={dialogOpen}
            item={dialog.item}
            onClose={() => setDialogOpen(false)}
            onSaved={(saved, created) => {
              toast.success(created ? t.created(saved.itemCd) : t.saved(saved.itemCd));
              setDialogOpen(false);
            }}
          />
        )}
      </div>
    </Can>
  );
}

function RowAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
