import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Eye, Handshake, Plus, Power, PowerOff, Search, Wallet } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { PERMISSIONS, SUPPLIER_READ_PERMISSIONS, SUPPLIER_WRITE_PERMISSIONS, type SupplierDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { RecordPaymentDialog } from '../payments/RecordPaymentDialog.js';
import { SupplierDrawer } from './SupplierDrawer.js';
import { useSetSupplierActive, useSuppliers } from './api.js';

const t = en.suppliers;
const PAGE_SIZE = 25;
type Status = '' | 'active' | 'inactive';

/** Purchases > Suppliers (CMSR-41): list, search and the supplier drawer (details, item mappings). */
export function SuppliersPage() {
  const canWrite = usePermission(SUPPLIER_WRITE_PERMISSIONS);
  const canPay = usePermission(PERMISSIONS.PURCHASES_MANAGE);
  const [payFor, setPayFor] = useState<SupplierDto | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState<{ supplier: SupplierDto | null; seq: number } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const toast = useToast();
  const confirm = useConfirm();
  const setActive = useSetSupplierActive();

  useEffect(() => setPage(1), [debouncedSearch, status]);

  const suppliers = useSuppliers({
    page,
    pageSize: PAGE_SIZE,
    q: debouncedSearch || undefined,
    active: status === '' ? undefined : status === 'active',
  });
  const filtered = Boolean(debouncedSearch || status);
  const total = suppliers.data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  const open = (supplier: SupplierDto | null) => {
    setDrawer({ supplier, seq: (drawer?.seq ?? 0) + 1 });
    setDrawerOpen(true);
  };

  const toggleActive = async (supplier: SupplierDto) => {
    if (supplier.active) {
      const ok = await confirm({ title: t.deactivateConfirm.title, message: t.deactivateConfirm.text(supplier.name), confirmLabel: t.deactivateConfirm.button });
      if (!ok) return;
    }
    try {
      const saved = await setActive.mutateAsync({ id: supplier.id, active: !supplier.active });
      toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={SUPPLIER_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Handshake className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canWrite && (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => open(null)}>
                {t.newSupplier}
              </Button>
            )
          }
        />
        {!canWrite && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <label className="relative min-w-[240px] flex-1">
              <span className="sr-only">{t.search}</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input className="field-input pl-9" placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <SearchSelect
              className="w-40"
              aria-label={t.columns.status}
              value={status}
              onChange={(next) => setStatus(next as Status)}
              options={[
                { value: '', label: t.allStatuses },
                { value: 'active', label: en.common.active },
                { value: 'inactive', label: en.common.inactive },
              ]}
            />
          </div>

          <div className="p-2">
            {suppliers.isLoading && <LoadingState />}
            {suppliers.isError && <ErrorState message={suppliers.error.message} onRetry={() => void suppliers.refetch()} />}
            {suppliers.data?.data.length === 0 && <EmptyState message={filtered ? t.emptyFiltered : t.empty} />}
            {suppliers.data && suppliers.data.data.length > 0 && (
              <div className={clsx('overflow-x-auto transition-opacity', suppliers.isPlaceholderData && 'opacity-60')}>
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.columns.name}</th>
                      <th className="px-4 py-3">{t.columns.tin}</th>
                      <th className="px-4 py-3">{t.columns.phone}</th>
                      <th className="px-4 py-3">{t.columns.terms}</th>
                      <th className="px-4 py-3 text-center">{t.columns.maps}</th>
                      <th className="px-4 py-3">{t.columns.status}</th>
                      <th className="rounded-r-lg px-4 py-3 text-center">{t.columns.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.data.data.map((supplier) => (
                      <tr key={supplier.id} className={clsx('border-b border-slate-100 last:border-0', !supplier.active && 'text-slate-400')}>
                        <td className="max-w-[280px] px-4 py-3">
                          <button
                            type="button"
                            onClick={() => open(supplier)}
                            className={clsx('block max-w-full truncate text-left font-medium hover:text-brand-600 hover:underline', supplier.active ? 'text-slate-900' : 'text-slate-500')}
                          >
                            {supplier.name}
                          </button>
                          {supplier.email && <span className="block truncate text-xs text-slate-500">{supplier.email}</span>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono">{supplier.tin ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono">{supplier.phone ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3">{t.days(supplier.paymentTermDays)}</td>
                        <td className="px-4 py-3 text-center">{supplier.itemMapCount}</td>
                        <td className="px-4 py-3">
                          <Badge tone={supplier.active ? 'green' : 'slate'}>{supplier.active ? en.common.active : en.common.inactive}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex justify-center gap-1.5">
                            <RowAction label={`${t.actions.open}: ${supplier.name}`} onClick={() => open(supplier)}>
                              <Eye className="h-4 w-4" />
                            </RowAction>
                            {canPay && supplier.active && (
                              <RowAction label={`${en.payments.record}: ${supplier.name}`} onClick={() => setPayFor(supplier)}>
                                <Wallet className="h-4 w-4" />
                              </RowAction>
                            )}
                            {canWrite && (
                              <RowAction
                                label={`${supplier.active ? t.actions.deactivate : t.actions.activate}: ${supplier.name}`}
                                disabled={setActive.isPending}
                                onClick={() => void toggleActive(supplier)}
                              >
                                {supplier.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
                              </RowAction>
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
                <RowAction label={t.previous} disabled={page === 1} onClick={() => setPage((value) => value - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </RowAction>
                <RowAction label={t.next} disabled={to >= total} onClick={() => setPage((value) => value + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </RowAction>
              </span>
            </div>
          )}
        </Card>

        {payFor && (
          <RecordPaymentDialog
            partyType="SUPPLIER"
            partyId={payFor.id}
            onClose={() => setPayFor(null)}
            onRecorded={(payment) => {
              setPayFor(null);
              toast.success(en.payments.done(payment.paymentNo));
            }}
          />
        )}
        {drawer && (
          <SupplierDrawer
            key={drawer.seq}
            open={drawerOpen}
            supplier={drawer.supplier}
            canWrite={canWrite}
            onClose={() => setDrawerOpen(false)}
            onSaved={(saved, created) => toast.success(created ? t.created(saved.name) : t.saved(saved.name))}
          />
        )}
      </div>
    </Can>
  );
}

function RowAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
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
