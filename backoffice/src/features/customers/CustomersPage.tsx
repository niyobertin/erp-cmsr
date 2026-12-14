import clsx from 'clsx';
import { ChevronLeft, ChevronRight, FileText, Info, Pencil, Plus, Power, PowerOff, Search, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  CUSTOMER_ACTIVE_PERMISSIONS,
  CUSTOMER_READ_PERMISSIONS,
  CUSTOMER_WRITE_PERMISSIONS,
  STATEMENT_READ_PERMISSIONS,
  type CustomerDto,
  type CustomerSyncStatus,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { CustomerFormDialog } from './CustomerFormDialog.js';
import { StatementDrawer } from './StatementDrawer.js';
import { useCustomers, useSetCustomerActive } from './api.js';

const t = en.customers;
const PAGE_SIZE = 25;
type Kind = '' | 'business' | 'person';
type Status = '' | 'active' | 'inactive';

const SYNC_TONES: Record<CustomerSyncStatus | 'NONE', 'amber' | 'green' | 'red' | 'slate'> = {
  PENDING: 'amber',
  SENT: 'green',
  FAILED: 'red',
  NONE: 'slate',
};

/** Customers (CMSR-38): search, business filter, RRA backup badge and the customer form. */
export function CustomersPage() {
  const canWrite = usePermission(CUSTOMER_WRITE_PERMISSIONS);
  const canToggle = usePermission(CUSTOMER_ACTIVE_PERMISSIONS);
  const canStatement = usePermission(STATEMENT_READ_PERMISSIONS);
  const [statementOf, setStatementOf] = useState<CustomerDto | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<Kind>('');
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ customer: CustomerDto | null; seq: number } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const toast = useToast();
  const confirm = useConfirm();
  const setActive = useSetCustomerActive();

  useEffect(() => setPage(1), [debouncedSearch, kind, status]);

  const customers = useCustomers({
    page,
    pageSize: PAGE_SIZE,
    q: debouncedSearch || undefined,
    isBusiness: kind === '' ? undefined : kind === 'business',
    active: status === '' ? undefined : status === 'active',
  });
  const filtered = Boolean(debouncedSearch || kind || status);
  const total = customers.data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  const openForm = (customer: CustomerDto | null) => {
    setForm({ customer, seq: (form?.seq ?? 0) + 1 });
    setFormOpen(true);
  };

  const toggleActive = async (customer: CustomerDto) => {
    if (customer.active) {
      const ok = await confirm({ title: t.deactivateConfirm.title, message: t.deactivateConfirm.text(customer.name), confirmLabel: t.deactivateConfirm.button });
      if (!ok) return;
    }
    try {
      const saved = await setActive.mutateAsync({ id: customer.id, active: !customer.active });
      toast.success(saved.active ? t.activated(saved.custNo) : t.deactivated(saved.custNo));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={CUSTOMER_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Users className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canWrite && (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => openForm(null)}>
                {t.newCustomer}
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
              className="w-44"
              aria-label={t.columns.kind}
              value={kind}
              onChange={(next) => setKind(next as Kind)}
              options={[
                { value: '', label: t.allKinds },
                { value: 'business', label: t.kinds.business },
                { value: 'person', label: t.kinds.person },
              ]}
            />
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
            {customers.isLoading && <LoadingState />}
            {customers.isError && <ErrorState message={customers.error.message} onRetry={() => void customers.refetch()} />}
            {customers.data?.data.length === 0 && <EmptyState message={filtered ? t.emptyFiltered : t.empty} />}
            {customers.data && customers.data.data.length > 0 && (
              <div className={clsx('overflow-x-auto transition-opacity', customers.isPlaceholderData && 'opacity-60')}>
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.columns.custNo}</th>
                      <th className="px-4 py-3">{t.columns.name}</th>
                      <th className="px-4 py-3">{t.columns.tin}</th>
                      <th className="px-4 py-3">{t.columns.mobile}</th>
                      <th className="px-4 py-3">{t.columns.kind}</th>
                      <th className="px-4 py-3 text-center">{t.columns.priceGroup}</th>
                      <th className="px-4 py-3">{t.columns.rra}</th>
                      <th className="px-4 py-3">{t.columns.status}</th>
                      {(canWrite || canToggle || canStatement) && <th className="rounded-r-lg px-4 py-3 text-center">{t.columns.actions}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {customers.data.data.map((customer) => {
                      const sync = customer.syncStatus ?? 'NONE';
                      return (
                        <tr key={customer.id} className={clsx('border-b border-slate-100 last:border-0', !customer.active && 'text-slate-400')}>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700">{customer.custNo}</td>
                          <td className="max-w-[260px] px-4 py-3">
                            <span className={clsx('block truncate font-medium', customer.active ? 'text-slate-900' : 'text-slate-500')}>{customer.name}</span>
                            {customer.email && <span className="block truncate text-xs text-slate-500">{customer.email}</span>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">{customer.tin ?? '—'}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">{customer.mobile ?? '—'}</td>
                          <td className="px-4 py-3">
                            <Badge tone={customer.isBusiness ? 'blue' : 'slate'}>{customer.isBusiness ? t.kinds.business : t.kinds.person}</Badge>
                          </td>
                          <td className="px-4 py-3 text-center">{customer.priceGroup ?? '—'}</td>
                          <td className="px-4 py-3">
                            <span
                              className="inline-flex whitespace-nowrap"
                              title={customer.syncStatus === 'FAILED' && customer.syncError ? t.syncFailedHint(customer.syncError) : t.syncHint[sync]}
                            >
                              <Badge tone={SYNC_TONES[sync]}>{t.sync[sync]}</Badge>
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={customer.active ? 'green' : 'slate'}>{customer.active ? en.common.active : en.common.inactive}</Badge>
                          </td>
                          {(canWrite || canToggle || canStatement) && (
                            <td className="px-4 py-3">
                              <span className="flex justify-center gap-1.5">
                                {canStatement && (
                                  <RowAction label={`${t.statement.open}: ${customer.custNo}`} onClick={() => setStatementOf(customer)}>
                                    <FileText className="h-4 w-4" />
                                  </RowAction>
                                )}
                                {canWrite && (
                                  <RowAction label={`${t.actions.edit}: ${customer.custNo}`} onClick={() => openForm(customer)}>
                                    <Pencil className="h-4 w-4" />
                                  </RowAction>
                                )}
                                {canToggle && (
                                  <RowAction
                                    label={`${customer.active ? t.actions.deactivate : t.actions.activate}: ${customer.custNo}`}
                                    disabled={setActive.isPending}
                                    onClick={() => void toggleActive(customer)}
                                  >
                                    {customer.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
                                  </RowAction>
                                )}
                              </span>
                            </td>
                          )}
                        </tr>
                      );
                    })}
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

        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {t.rraNote}
        </p>

        {form && (
          <CustomerFormDialog
            key={form.seq}
            open={formOpen}
            customer={form.customer}
            onClose={() => setFormOpen(false)}
            onSaved={(saved, created) => {
              toast.success(created ? t.created(saved.custNo) : t.saved(saved.custNo));
              setFormOpen(false);
            }}
          />
        )}
        <StatementDrawer customer={statementOf} onClose={() => setStatementOf(null)} />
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
