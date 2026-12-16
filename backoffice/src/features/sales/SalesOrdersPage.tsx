import { zodResolver } from '@hookform/resolvers/zod';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  ApiClientError,
  INVOICE_READ_PERMISSIONS,
  PERMISSIONS,
  salesOrderSchema,
  toKigaliIsoDate,
  type CreditLimitExceededDetails,
  type SalesOrderDetailDto,
  type SalesOrderStatus,
} from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Detail } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { deliverReceipt } from './delivery.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useCustomers } from '../customers/api.js';
import { useItems } from '../items/api.js';
import {
  cancelSalesOrder,
  confirmSalesOrder,
  invoiceSalesOrder,
  quoteCart,
  saveSalesOrder,
  useCustomerCredit,
  usePaymentMethods,
  useSalesOrder,
  useSalesOrders,
} from './api.js';
import { CreditOverrideDialog } from './CreditOverrideDialog.js';
import { creditLimitDetails } from './creditOverride.js';
import { LinesEditor, type EditableLine } from './LinesEditor.js';
import { PaymentPanel, defaultPaymentChoice, type PaymentChoice } from './PaymentPanel.js';
import { buildWholesalePayments } from './wholesale.js';

const t = en.sales.orders;
const tones: Record<SalesOrderStatus, 'slate' | 'blue' | 'green' | 'red'> = {
  DRAFT: 'slate',
  CONFIRMED: 'blue',
  INVOICED: 'green',
  CANCELLED: 'red',
};
const PAGE_SIZE = 25;
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const errorText = (caught: unknown) =>
  caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;

type OrderFormValues = { customerId: string; lines: EditableLine[]; notes?: string };

/** Sales › Sales orders (CMSR-55): wholesale orders that become signed NS invoices. No stock is reserved. */
export function SalesOrdersPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ order: SalesOrderDetailDto | null; seq: number } | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const orders = useSalesOrders({ q: q || undefined, status: status || undefined, page, pageSize: PAGE_SIZE });
  const total = orders.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);

  return (
    <Can permission={INVOICE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<ClipboardList className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <Can permission={PERMISSIONS.SALES_CREATE}>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ order: null, seq: (form?.seq ?? 0) + 1 })}>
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
              {(Object.keys(tones) as SalesOrderStatus[]).map((value) => (
                <option key={value} value={value}>
                  {t.statuses[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="p-2">
            {orders.isLoading && <LoadingState />}
            {orders.isError && <ErrorState message={orders.error.message} onRetry={() => void orders.refetch()} />}
            {orders.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {(orders.data?.data.length ?? 0) > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.order}</th>
                      <th className="px-4 py-3">{t.customer}</th>
                      <th className="px-4 py-3 text-right">{t.estimated}</th>
                      <th className="px-4 py-3">{t.status}</th>
                      <th className="rounded-r-lg px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {orders.data!.data.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">SO {row.soNo}</td>
                        <td className="px-4 py-3">{row.customerName}</td>
                        <td className="px-4 py-3 text-right font-mono">{money(row.estimatedTotal)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={tones[row.status]}>{t.statuses[row.status]}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <RowMenu label={en.common.actions} items={[{ label: t.open, onSelect: () => setOpenId(row.id) }]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.sales.page(first, last, total)}</span>
              <span className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>
                  {en.sales.previous}
                </Button>
                <Button variant="secondary" size="sm" disabled={last >= total} onClick={() => setPage((value) => value + 1)}>
                  {en.sales.next}
                </Button>
              </span>
            </div>
          )}
        </Card>
        {form && (
          <OrderFormDrawer
            key={form.seq}
            order={form.order}
            onClose={() => setForm(null)}
            onSaved={(order) => {
              setForm(null);
              setOpenId(order.id);
            }}
          />
        )}
        <OrderDetailDrawer
          id={openId}
          onClose={() => setOpenId(null)}
          onEdit={(order) => {
            setOpenId(null);
            setForm({ order, seq: (form?.seq ?? 0) + 1 });
          }}
        />
      </div>
    </Can>
  );
}

function OrderFormDrawer({
  order,
  onClose,
  onSaved,
}: {
  order: SalesOrderDetailDto | null;
  onClose: () => void;
  onSaved: (order: SalesOrderDetailDto) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const customers = useCustomers({ active: true, pageSize: 100 });
  const items = useItems({ active: true, pageSize: 100 });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formState = useForm<OrderFormValues>({
    resolver: zodResolver(salesOrderSchema),
    defaultValues: {
      customerId: order?.customerId ?? '',
      notes: order?.notes ?? '',
      lines: (order?.lines ?? []).map((line) => ({
        itemId: line.itemId,
        qty: line.qty,
        discountRate: Number(line.discountRate),
      })),
    },
  });
  const lines = formState.watch('lines');

  const submit = formState.handleSubmit(
    async (values) => {
      setError(null);
      setSaving(true);
      try {
        const saved = await saveSalesOrder(salesOrderSchema.parse(values), order?.id);
        await queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
        toast.success(t.saved(saved.soNo));
        onSaved(saved);
      } catch (caught) {
        setError(errorText(caught));
      } finally {
        setSaving(false);
      }
    },
    () => setError(t.validationError),
  );

  return (
    <Drawer open onClose={onClose} title={order ? `${t.editTitle} · SO ${order.soNo}` : t.create} className="max-w-3xl">
      <form onSubmit={(event) => void submit(event)} className="space-y-5 p-5">
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>
            {t.customer} <span className="text-red-500">*</span>
          </span>
          <select className="field-input w-full" {...formState.register('customerId')}>
            <option value="">{t.chooseCustomer}</option>
            {customers.data?.data.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
                {customer.tin ? ` · ${customer.tin}` : ''}
              </option>
            ))}
          </select>
          {formState.formState.errors.customerId && (
            <span role="alert" className="block text-xs text-red-600">
              {t.customerRequired}
            </span>
          )}
        </label>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-800">{t.items}</h3>
          {items.isError && <ErrorState message={items.error.message} onRetry={() => void items.refetch()} />}
          <LinesEditor
            items={items.data?.data ?? []}
            lines={lines}
            onChange={(next) => formState.setValue('lines', next, { shouldValidate: true })}
            labels={t}
          />
          <p className="text-xs text-slate-500">{t.noStockNote}</p>
        </div>
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{t.notes}</span>
          <textarea className="field-input w-full" rows={2} maxLength={400} {...formState.register('notes')} />
        </label>
        {error && <ErrorState message={error} />}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? en.common.saving : t.save}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

function OrderDetailDrawer({
  id,
  onClose,
  onEdit,
}: {
  id: string | null;
  onClose: () => void;
  onEdit: (order: SalesOrderDetailDto) => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirmDialog = useConfirm();
  const detail = useSalesOrder(id);
  const methods = usePaymentMethods();
  const [choice, setChoice] = useState<PaymentChoice>(defaultPaymentChoice);
  const [custMobile, setCustMobile] = useState('');
  const [purchaseCode, setPurchaseCode] = useState('');
  const [invoicing, setInvoicing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exactTotal, setExactTotal] = useState<string | null>(null);
  const [overrideFor, setOverrideFor] = useState<CreditLimitExceededDetails | null>(null);
  const [approvedBy, setApprovedBy] = useState<string | null>(null);
  const order = detail.data;
  const credit = useCustomerCredit(invoicing && choice.credit && order ? order.customerId : null);
  // Switching to another order closes any half-made invoice of the previous one.
  useEffect(() => {
    setInvoicing(false);
    setExactTotal(null);
    setError(null);
    setCustMobile('');
    setPurchaseCode('');
  }, [id]);
  const customers = useCustomers({ active: true, pageSize: 100 });
  const buyer = customers.data?.data.find((customer) => customer.id === order?.customerId);
  const termDays = buyer?.paymentTermDays ?? 0;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
  const run = async (action: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const startInvoice = () =>
    run(async () => {
      if (!order) return;
      // The exact total with VAT of the order's lines, so payments can be built before signing.
      const quote = await quoteCart({
        customerId: order.customerId,
        lines: order.lines.map((line) => ({ itemId: line.itemId, qty: line.qty, unitPrice: line.unitPrice, discountRate: Number(line.discountRate) })),
      });
      setExactTotal(quote.totals.totAmt);
      setChoice(defaultPaymentChoice);
      setInvoicing(true);
    });

  const createInvoice = (overrideToken?: string) =>
    run(async () => {
      if (!order || !exactTotal) return;
      const payments = buildWholesalePayments({ total: exactTotal, ...choice });
      try {
        const result = await invoiceSalesOrder(order.id, { payments, overrideToken, custMobile: custMobile || undefined, purchaseCode: purchaseCode || undefined }, crypto.randomUUID());
        await refresh();
        await queryClient.invalidateQueries({ queryKey: ['invoices'] });
        await queryClient.invalidateQueries({ queryKey: ['customers', 'credit'] });
        toast.success(t.invoiced(result.invoice.invcNo));
        setInvoicing(false);
        void deliverReceipt(result.invoice, 'download', 'A4').catch((caught: Error) => toast.error(caught.message));
      } catch (caught) {
        // CMSR-40: over the credit limit: a manager can approve, then the same invoice is sent again.
        const limit = creditLimitDetails(caught);
        if (!limit) throw caught;
        setOverrideFor(limit);
      }
    });

  return (
    <Drawer open={Boolean(id)} onClose={() => { setInvoicing(false); onClose(); }} title={order ? `SO ${order.soNo}` : t.order} className="max-w-3xl">
      <div className="space-y-5 p-5">
        {detail.isLoading && <LoadingState />}
        {detail.isError && <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />}
        {order && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Detail label={t.customer} value={order.customerName} />
              <Detail label={t.status} value={<Badge tone={tones[order.status]}>{t.statuses[order.status]}</Badge>} />
              <Detail label={t.estimated} value={`${money(order.estimatedTotal)} RWF`} />
              <Detail label={t.createdBy} value={order.createdBy} />
              {order.confirmedAt && (
                <Detail label={t.confirmedAt} value={toKigaliIsoDate(new Date(order.confirmedAt))} />
              )}
              {order.invoiceNo !== null && <Detail label={t.invoiceNo} value={`NS ${order.invoiceNo}`} />}
              {order.notes && <Detail label={t.notes} value={order.notes} />}
            </div>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <th className="rounded-l-lg px-3 py-2">{t.items}</th>
                  <th className="px-3 py-2 text-right">{t.quantity}</th>
                  <th className="px-3 py-2 text-right">{t.unitPrice}</th>
                  <th className="rounded-r-lg px-3 py-2 text-right">{t.discount}</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((line) => (
                  <tr key={line.lineNo} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">{line.itemName}</td>
                    <td className="px-3 py-2 text-right font-mono">{line.qty}</td>
                    <td className="px-3 py-2 text-right font-mono">{money(line.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-mono">{line.discountRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-500">{t.estimatedHint}</p>
            {error && <ErrorState message={error} />}
            {invoicing && exactTotal && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm font-medium text-slate-700">
                  <span>{en.sales.wholesale.mobile}</span>
                  <input type="tel" inputMode="tel" className="field-input w-full font-mono" maxLength={10} placeholder={buyer?.mobile ?? '0788123456'} value={custMobile} onChange={(event) => setCustMobile(event.target.value.replace(/\D/g, ''))} />
                  <span className="block text-xs text-slate-500">{en.sales.wholesale.mobileHint}</span>
                </label>
                {buyer?.tin && (
                  <label className="block space-y-1 text-sm font-medium text-slate-700">
                    <span>{en.sales.wholesale.purchaseCode}</span>
                    <input className="field-input w-full font-mono" maxLength={6} value={purchaseCode} onChange={(event) => setPurchaseCode(event.target.value.replace(/[^A-Za-z0-9]/g, ''))} />
                    <span className="block text-xs text-slate-500">{en.sales.wholesale.purchaseCodeHint}</span>
                  </label>
                )}
              </div>
            )}
            {invoicing && exactTotal && (
              <PaymentPanel
                total={exactTotal}
                saleDay={toKigaliIsoDate()}
                termDays={termDays}
                methods={methods.data ?? [{ cd: '01', name: 'CASH' }]}
                choice={choice}
                onChange={setChoice}
                credit={credit.data}
                creditLoading={credit.isLoading}
              >
                <p className="text-sm text-slate-700">
                  {en.sales.wholesale.total}: <span className="font-mono font-semibold">{money(exactTotal)}</span>
                </p>
              </PaymentPanel>
            )}
            {approvedBy && <p className="text-xs text-emerald-700">{en.sales.override.approvedBy(approvedBy)}</p>}
            <Can permission={PERMISSIONS.SALES_CREATE}>
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
                {order.status === 'DRAFT' && (
                  <>
                    <Button variant="secondary" disabled={busy} onClick={() => onEdit(order)}>
                      {t.edit}
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const confirmed = await confirmSalesOrder(order.id);
                          await refresh();
                          toast.success(t.confirmed(confirmed.soNo));
                        })
                      }
                    >
                      {t.confirm}
                    </Button>
                  </>
                )}
                {(order.status === 'DRAFT' || order.status === 'CONFIRMED') && (
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const ok = await confirmDialog({
                          title: t.cancel,
                          message: `SO ${order.soNo}`,
                          confirmLabel: t.cancel,
                        });
                        if (!ok) return;
                        const cancelled = await cancelSalesOrder(order.id);
                        await refresh();
                        toast.success(t.cancelled(cancelled.soNo));
                      })
                    }
                  >
                    {t.cancel}
                  </Button>
                )}
                {order.status === 'CONFIRMED' && !invoicing && (
                  <Button disabled={busy} onClick={() => void startInvoice()}>
                    {t.invoice}
                  </Button>
                )}
                {order.status === 'CONFIRMED' && invoicing && (
                  <Button disabled={busy} onClick={() => void createInvoice()}>
                    {busy ? en.sales.wholesale.creating : en.sales.wholesale.create}
                  </Button>
                )}
              </div>
            </Can>
          </>
        )}
      </div>
      <CreditOverrideDialog
        details={overrideFor}
        onClose={() => setOverrideFor(null)}
        onApproved={(token, managerName) => {
          setOverrideFor(null);
          setApprovedBy(managerName);
          void createInvoice(token);
        }}
      />
    </Drawer>
  );
}
