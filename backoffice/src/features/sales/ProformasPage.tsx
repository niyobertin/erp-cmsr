import { zodResolver } from '@hookform/resolvers/zod';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { FormEvent } from 'react';
import {
  addDaysIso,
  ApiClientError,
  convertProformaSchema,
  createProformaSchema,
  emailProformaSchema,
  INVOICE_READ_PERMISSIONS,
  PERMISSIONS,
  toKigaliIsoDate,
  type CreateProforma,
  type PosBootstrapDto,
  type ProformaPriceChangeDto,
  type ProformaStatus,
} from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { Download, FileText, Mail, Plus, ReceiptText } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, PageHeader } from '../../components/ui/Card.js';
import { Skeleton, SkeletonTableRows } from '../../components/ui/Skeleton.js';
import { Button } from '../../components/ui/Button.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { downloadFile } from '../../lib/download.js';
import { api } from '../../lib/api.js';
import { useCustomers } from '../customers/api.js';
import { useItems } from '../items/api.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import {
  convertProforma,
  createProforma,
  emailProforma,
  useProforma,
  useProformas,
} from './api.js';

type ProformaLineInput = { itemId: string; qty: string; discountRate: number };
type ProformaFormValues = Omit<CreateProforma, 'lines' | 'validUntil'> & {
  lines: ProformaLineInput[];
  validUntil: string;
};

const t = en.sales.proformas;
const statusTone: Record<ProformaStatus, 'green' | 'blue' | 'slate'> = {
  OPEN: 'green',
  CONVERTED: 'blue',
  EXPIRED: 'slate',
};

const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function priceChangesFrom(details: unknown): ProformaPriceChangeDto[] {
  if (typeof details !== 'object' || details === null || !('priceChanges' in details)) return [];
  const rows = details.priceChanges;
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row): row is ProformaPriceChangeDto =>
      typeof row === 'object' &&
      row !== null &&
      'itemId' in row &&
      'itemName' in row &&
      'quantity' in row &&
      'previousUnitPrice' in row &&
      'currentUnitPrice' in row &&
      'previousTotal' in row &&
      'currentTotal' in row &&
      typeof row.itemId === 'string' &&
      typeof row.itemName === 'string' &&
      typeof row.quantity === 'string' &&
      typeof row.previousUnitPrice === 'string' &&
      typeof row.currentUnitPrice === 'string' &&
      typeof row.previousTotal === 'string' &&
      typeof row.currentTotal === 'string',
  );
}

export function ProformasPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const proformas = useProformas({
    q: q || undefined,
    status: status || undefined,
    page,
    pageSize: 25,
  });
  const items = useItems({ active: true, q: q || undefined, pageSize: 100 });
  const customers = useCustomers({ active: true, q: q || undefined, pageSize: 100 });
  const createForm = useForm<ProformaFormValues>({
    resolver: zodResolver(createProformaSchema),
    defaultValues: {
      customerId: undefined,
      custTin: undefined,
      custName: undefined,
      custMobile: undefined,
      purchaseCode: undefined,
      lines: [],
      validUntil: addDaysIso(toKigaliIsoDate(), 30),
      remark: undefined,
    },
  });

  const submit = createForm.handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const body = createProformaSchema.parse(values);
        const created = await createProforma(body, crypto.randomUUID());
        await queryClient.invalidateQueries({ queryKey: ['proformas'] });
        setFormOpen(false);
        setCreatedId(created.invoice.id);
        setOpenId(created.invoice.id);
        createForm.reset({
          lines: [],
          validUntil: addDaysIso(toKigaliIsoDate(), 30),
        });
      } catch (error) {
        setFormError(error instanceof Error ? error.message : en.common.error);
      }
    },
    () => setFormError(t.validationError),
  );

  const total = proformas.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * 25 + 1;
  const last = Math.min(page * 25, total);

  return (
    <Can
      permission={INVOICE_READ_PERMISSIONS}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<FileText className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <Can permission={PERMISSIONS.SALES_CREATE}>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>
                {t.create}
              </Button>
            </Can>
          }
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
            <input
              className="field-input min-w-[240px] flex-1"
              placeholder={t.search}
              aria-label={t.search}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
            <select
              className="field-input w-48"
              aria-label={t.status}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">{t.allStatuses}</option>
              {(['OPEN', 'CONVERTED', 'EXPIRED'] as const).map((value) => (
                <option key={value} value={value}>
                  {t.statuses[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="p-2">
            {proformas.isError && (
              <ErrorState
                message={proformas.error.message}
                onRetry={() => void proformas.refetch()}
              />
            )}
            {proformas.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {(proformas.isLoading || (proformas.data?.data.length ?? 0) > 0) && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.proforma}</th>
                      <th className="px-4 py-3">{t.customer}</th>
                      <th className="px-4 py-3">{t.validUntil}</th>
                      <th className="px-4 py-3 text-right">{t.total}</th>
                      <th className="px-4 py-3">{t.status}</th>
                      <th className="rounded-r-lg px-4 py-3" />
                    </tr>
                  </thead>
                  {proformas.isLoading ? (
                    <SkeletonTableRows
                      rows={25}
                      cellClassName="px-4 py-3"
                      columns={['w-20', 'w-36', 'w-24', 'ml-auto w-20', 'w-20', 'ml-auto w-14']}
                    />
                  ) : (
                    <tbody>
                      {proformas.data!.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">
                            PS {row.invcNo}
                          </td>
                          <td className="px-4 py-3">{row.custName ?? en.sales.walkIn}</td>
                          <td className="px-4 py-3">{row.validUntil}</td>
                          <td className="px-4 py-3 text-right font-mono">
                            {money(row.totals.totAmt)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={statusTone[row.proformaStatus]}>
                              {t.statuses[row.proformaStatus]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <RowMenu label={en.common.actions} items={[{ label: t.open, onSelect: () => setOpenId(row.id) }]} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  )}
                </table>
              </div>
            )}
          </div>
          {(proformas.isLoading || total > 0) && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              {proformas.isLoading ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                <span>{`${first}–${last} of ${total}`}</span>
              )}
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  {en.sales.previous}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={last >= total}
                  onClick={() => setPage((value) => value + 1)}
                >
                  {en.sales.next}
                </Button>
              </span>
            </div>
          )}
        </Card>
        <Drawer
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={t.create}
          className="max-w-3xl"
        >
          <form onSubmit={submit} className="space-y-5 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>{t.customer}</span>
                <select className="field-input w-full" {...createForm.register('customerId')}>
                  <option value="">{en.sales.walkIn}</option>
                  {customers.data?.data.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                      {customer.tin ? ` · ${customer.tin}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>{t.validUntil}</span>
                <input
                  type="date"
                  className="field-input w-full"
                  {...createForm.register('validUntil')}
                />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>{t.customerName}</span>
                <input className="field-input w-full" {...createForm.register('custName')} />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-700">
                <span>{t.customerTin}</span>
                <input
                  className="field-input w-full"
                  maxLength={9}
                  {...createForm.register('custTin')}
                />
              </label>
            </div>
            <label className="block space-y-1 text-sm font-medium text-slate-700">
              <span>{t.customerMobile}</span>
              <input
                type="tel"
                className="field-input w-full"
                {...createForm.register('custMobile')}
              />
            </label>
            <label className="block space-y-1 text-sm font-medium text-slate-700">
              <span>{t.purchaseCode}</span>
              <input
                className="field-input w-full"
                maxLength={6}
                {...createForm.register('purchaseCode')}
              />
            </label>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">{t.items}</h3>
                <select
                  aria-label={t.addItem}
                  className="field-input max-w-[260px]"
                  value=""
                  onChange={(event) => {
                    if (!event.target.value) return;
                    const lines = createForm.getValues('lines');
                    createForm.setValue(
                      'lines',
                      [...lines, { itemId: event.target.value, qty: '1', discountRate: 0 }],
                      { shouldValidate: true },
                    );
                  }}
                >
                  <option value="">{t.addItem}</option>
                  {items.data?.data.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.defaultPrice} RWF
                    </option>
                  ))}
                </select>
              </div>
              {items.isLoading && (
                <div role="status" aria-label={t.loadingItems} className="space-y-2 py-2">
                  <Skeleton className="h-control w-full rounded-lg" />
                  <Skeleton className="h-control w-full rounded-lg" />
                </div>
              )}
              {items.isError && (
                <ErrorState message={items.error.message} onRetry={() => void items.refetch()} />
              )}
              <div className="space-y-2">
                {createForm.watch('lines').map((line, index) => {
                  const item = items.data?.data.find((row) => row.id === line.itemId);
                  return (
                    <div
                      key={`${line.itemId}-${index}`}
                      className="grid grid-cols-[1fr_90px_100px_auto] items-center gap-2 rounded-lg border border-slate-200 p-3"
                    >
                      <span className="truncate text-sm font-medium text-slate-700">
                        {item?.name ?? line.itemId}
                      </span>
                      <input
                        aria-label={`${t.quantity} ${index + 1}`}
                        type="number"
                        min="0.001"
                        step="0.001"
                        className="field-input"
                        {...createForm.register(`lines.${index}.qty`)}
                      />
                      <input
                        aria-label={`${t.discount} ${index + 1}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        className="field-input"
                        {...createForm.register(`lines.${index}.discountRate`, {
                          valueAsNumber: true,
                        })}
                      />
                      <button
                        type="button"
                        className="text-xs font-semibold text-red-600"
                        onClick={() =>
                          createForm.setValue(
                            'lines',
                            createForm.getValues('lines').filter((_, row) => row !== index),
                            { shouldValidate: true },
                          )
                        }
                      >
                        {t.remove}
                      </button>
                    </div>
                  );
                })}
                {createForm.watch('lines').length === 0 && <EmptyState message={t.noItems} />}
              </div>
            </div>
            <label className="block space-y-1 text-sm font-medium text-slate-700">
              <span>{t.remark}</span>
              <textarea
                className="field-input w-full"
                rows={2}
                {...createForm.register('remark')}
              />
            </label>
            {formError && <ErrorState message={formError} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>
                {en.common.cancel}
              </Button>
              <Button type="submit" disabled={createForm.formState.isSubmitting}>
                {createForm.formState.isSubmitting ? t.signing : t.create}
              </Button>
            </div>
          </form>
        </Drawer>
        <ProformaDrawer
          id={openId}
          onClose={() => setOpenId(null)}
          created={createdId === openId}
        />
      </div>
    </Can>
  );
}

function ProformaDrawer({
  id,
  onClose,
  created,
}: {
  id: string | null;
  onClose: () => void;
  created: boolean;
}) {
  const queryClient = useQueryClient();
  const proforma = useProforma(id);
  const bootstrap = useQuery({
    queryKey: ['pos', 'bootstrap'],
    queryFn: () => api.get<PosBootstrapDto>('/api/v1/pos/bootstrap'),
    enabled: Boolean(id),
    staleTime: 60_000,
  });
  const row = proforma.data;
  const [email, setEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('01');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [priceChanges, setPriceChanges] = useState<ProformaPriceChangeDto[]>([]);
  const [conversionError, setConversionError] = useState<string | null>(null);
  const [conversionKey, setConversionKey] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [saleReceipt, setSaleReceipt] = useState<{
    label: string;
    no: number;
    text: string;
  } | null>(null);

  const sendEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!id) return;
    setEmailError(null);
    setEmailStatus(null);
    try {
      const parsed = emailProformaSchema.parse({ to: email });
      await emailProforma(id, parsed.to);
      setEmailStatus(t.emailSent);
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : en.common.error);
    }
  };
  const downloadPdf = async () => {
    if (!row) return;
    setDownloading(true);
    try {
      await downloadFile(`/api/v1/proformas/${row.id}/pdf`, `proforma-${row.invcNo}.pdf`);
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : en.common.error);
    } finally {
      setDownloading(false);
    }
  };
  const convert = async (confirmPriceChanges: boolean) => {
    if (!row) return;
    setConverting(true);
    setConversionError(null);
    try {
      const input = convertProformaSchema.parse({
        payments: [{ methodCd: paymentMethod, amount: paymentAmount || row.totals.totAmt }],
      });
      const result = await convertProforma(
        row.id,
        input,
        confirmPriceChanges,
        conversionKey ?? crypto.randomUUID(),
      );
      setConversionKey(null);
      setPriceChanges([]);
      setSaleReceipt({
        label: result.invoice.label,
        no: result.invoice.invcNo,
        text: result.receiptText,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['proformas'] }),
        queryClient.invalidateQueries({ queryKey: ['invoices'] }),
      ]);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'PROFORMA_PRICE_CHANGES') {
        setConversionKey((key) => key ?? crypto.randomUUID());
        setPriceChanges(priceChangesFrom(error.details));
        if (
          typeof error.details === 'object' &&
          error.details !== null &&
          'currentTotal' in error.details &&
          typeof error.details.currentTotal === 'string'
        ) {
          setPaymentAmount(error.details.currentTotal);
        }
      } else {
        setConversionError(error instanceof Error ? error.message : en.common.error);
      }
    } finally {
      setConverting(false);
    }
  };

  return (
    <Drawer
      open={Boolean(id)}
      onClose={onClose}
      title={row ? `PS ${row.invcNo}` : t.detail}
      className="max-w-3xl"
    >
      <div className="space-y-5 p-5">
        {proforma.isLoading && (
          <div role="status" aria-label={t.detail} className="space-y-5">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-6 w-36" />
            </div>
            <Skeleton className="h-control w-36" />
            <div className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_auto]">
              <Skeleton className="h-control w-full" />
              <Skeleton className="h-control w-28" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-5 w-32" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-5 w-24" />
              </div>
            </div>
            <div className="flex justify-center rounded-xl bg-slate-100 p-4">
              <Skeleton className="h-[280px] w-full max-w-[360px]" />
            </div>
            <section className="space-y-3 rounded-xl border border-slate-200 p-4">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-3/4" />
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Skeleton className="h-control w-full" />
                <Skeleton className="h-control w-full" />
                <Skeleton className="h-control w-28" />
              </div>
            </section>
          </div>
        )}
        {proforma.isError && (
          <ErrorState message={proforma.error.message} onRetry={() => void proforma.refetch()} />
        )}
        {row && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone[row.proformaStatus]}>{t.statuses[row.proformaStatus]}</Badge>
              <span className="text-sm text-slate-600">
                {t.validUntil}: {row.validUntil}
              </span>
              {created && <Badge tone="blue">{t.justCreated}</Badge>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                icon={<Download className="h-4 w-4" />}
                disabled={downloading}
                onClick={() => void downloadPdf()}
              >
                {downloading ? t.downloading : t.downloadPdf}
              </Button>
            </div>
            <form
              onSubmit={(event) => void sendEmail(event)}
              className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 p-3"
            >
              <label className="min-w-[220px] flex-1 space-y-1 text-sm font-medium text-slate-700">
                <span>{t.emailAddress}</span>
                <input
                  type="email"
                  required
                  className="field-input w-full"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <Button variant="secondary" type="submit" icon={<Mail className="h-4 w-4" />}>
                {t.emailPdf}
              </Button>
            </form>
            {emailStatus && (
              <p role="status" className="text-sm text-emerald-700">
                {emailStatus}
              </p>
            )}
            {emailError && <ErrorState message={emailError} />}
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-slate-500">{t.customer}</dt>
                <dd className="font-medium">{row.custName ?? en.sales.walkIn}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t.total}</dt>
                <dd className="font-mono font-medium">{money(row.totals.totAmt)} RWF</dd>
              </div>
            </dl>
            <div className="flex justify-center rounded-xl bg-slate-100 p-4">
              <ReceiptPreview text={row.receiptText ?? ''} width={48} className="shadow-sm" />
            </div>
            {row.proformaStatus === 'OPEN' && (
              <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">{t.convert}</h3>
                <p className="text-sm text-slate-600">{t.convertHelp}</p>
                {bootstrap.isLoading && (
                  <div
                    role="status"
                    aria-label={t.loadingPayments}
                    className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
                  >
                    <Skeleton className="h-control w-full" />
                    <Skeleton className="h-control w-full" />
                    <Skeleton className="h-control w-28" />
                  </div>
                )}
                {bootstrap.isError && (
                  <ErrorState
                    message={bootstrap.error.message}
                    onRetry={() => void bootstrap.refetch()}
                  />
                )}
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  <select
                    className="field-input"
                    aria-label={t.paymentMethod}
                    value={paymentMethod}
                    onChange={(event) => setPaymentMethod(event.target.value)}
                  >
                    {(bootstrap.data?.paymentMethods ?? [{ cd: '01', name: 'CASH' }]).map(
                      (method) => (
                        <option key={method.cd} value={method.cd}>
                          {method.name}
                        </option>
                      ),
                    )}
                  </select>
                  <input
                    aria-label={t.paymentAmount}
                    className="field-input"
                    inputMode="decimal"
                    value={paymentAmount || row.totals.totAmt}
                    onChange={(event) => setPaymentAmount(event.target.value)}
                  />
                  <Button
                    disabled={converting || bootstrap.isLoading}
                    onClick={() => void convert(false)}
                  >
                    {converting ? t.converting : t.convert}
                  </Button>
                </div>
                {priceChanges.length > 0 && (
                  <div className="space-y-3 rounded-lg bg-amber-50 p-3">
                    <p className="text-sm font-semibold text-amber-900">{t.priceChanges}</p>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[580px] text-left text-xs">
                        <thead>
                          <tr>
                            <th className="py-2">{t.item}</th>
                            <th>{t.oldPrice}</th>
                            <th>{t.newPrice}</th>
                            <th>{t.oldTotal}</th>
                            <th>{t.newTotal}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {priceChanges.map((change, index) => (
                            <tr
                              key={`${change.itemId}-${index}`}
                              className="border-t border-amber-200"
                            >
                              <td className="py-2">
                                {change.itemName} × {change.quantity}
                              </td>
                              <td>{money(change.previousUnitPrice)}</td>
                              <td>{money(change.currentUnitPrice)}</td>
                              <td>{money(change.previousTotal)}</td>
                              <td>{money(change.currentTotal)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Button disabled={converting} onClick={() => void convert(true)}>
                      {t.confirmCurrentPrices}
                    </Button>
                  </div>
                )}
                {conversionError && <ErrorState message={conversionError} />}
              </section>
            )}
            {saleReceipt && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <ReceiptText className="h-4 w-4" /> {t.convertedTo} {saleReceipt.label}{' '}
                  {saleReceipt.no}
                </h3>
                <div className="flex justify-center rounded-xl bg-slate-100 p-4">
                  <ReceiptPreview text={saleReceipt.text} width={48} className="shadow-sm" />
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
