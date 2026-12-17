import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  ApiClientError,
  PERMISSIONS,
  createSaleSchema,
  toKigaliIsoDate,
  type CreditLimitExceededDetails,
  type SalesInvoiceDetailDto,
} from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Card, ErrorState, PageHeader } from '../../components/ui/Card.js';
import { Button } from '../../components/ui/Button.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { deliverReceipt } from './delivery.js';
import { useCustomers } from '../customers/api.js';
import { useItems } from '../items/api.js';
import { createWholesaleInvoice, quoteCart, useCustomerCredit, usePaymentMethods } from './api.js';
import { CreditOverrideDialog } from './CreditOverrideDialog.js';
import { creditLimitDetails } from './creditOverride.js';
import { LinesEditor, type EditableLine } from './LinesEditor.js';
import { PaymentPanel, defaultPaymentChoice, type PaymentChoice } from './PaymentPanel.js';
import { buildWholesalePayments } from './wholesale.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';

const t = en.sales.wholesale;
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const wholesaleFormSchema = z.object({
  customerId: z.string().uuid(),
  custMobile: z.string().trim().max(20).optional(),
  purchaseCode: z.string().trim().max(6).optional(),
  remark: z.string().trim().max(400).optional(),
  lines: z.array(z.object({ itemId: z.string().uuid(), qty: z.string(), discountRate: z.number() })).min(1),
});
type FormValues = { customerId: string; custMobile?: string; purchaseCode?: string; remark?: string; lines: EditableLine[] };

/** Sales › New invoice (CMSR-55): wholesale mode. A registered customer is required; the unpaid part may go on credit. */
export function WholesaleInvoicePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const customers = useCustomers({ active: true, pageSize: 100 });
  const items = useItems({ active: true, pageSize: 100 });
  const methods = usePaymentMethods();
  const [choice, setChoice] = useState<PaymentChoice>(defaultPaymentChoice);
  const [total, setTotal] = useState<{ totAmt: string; totTaxAmt: string } | null>(null);
  const [pricing, setPricing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<SalesInvoiceDetailDto | null>(null);
  // CMSR-40: a credit sale over the limit asks a manager, then is sent again with their single-use token.
  const [overrideFor, setOverrideFor] = useState<{ details: CreditLimitExceededDetails; values: FormValues } | null>(null);
  const [approvedBy, setApprovedBy] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(wholesaleFormSchema),
    defaultValues: { customerId: '', custMobile: '', purchaseCode: '', remark: '', lines: [] },
  });
  const customerId = form.watch('customerId');
  const lines = form.watch('lines');
  const customer = customers.data?.data.find((row) => row.id === customerId);
  const credit = useCustomerCredit(choice.credit && customerId ? customerId : null);

  // Re-price whenever the customer or the lines change: the total (with VAT) is what the payments must cover.
  const key = JSON.stringify({ customerId, lines });
  useEffect(() => {
    if (!customerId || lines.length === 0) {
      setTotal(null);
      return;
    }
    let current = true;
    setPricing(true);
    quoteCart({
      customerId,
      lines: lines.map((line) => ({ itemId: line.itemId, qty: line.qty, discountRate: line.discountRate })),
    })
      .then((quote) => {
        if (current) {
          setTotal({ totAmt: quote.totals.totAmt, totTaxAmt: quote.totals.totTaxAmt });
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (current) {
          setTotal(null);
          setError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
        }
      })
      .finally(() => {
        if (current) setPricing(false);
      });
    return () => {
      current = false;
    };
  }, [key]);

  const send = async (values: FormValues, overrideToken?: string) => {
    if (!total) return;
    setError(null);
    setSaving(true);
    try {
      const body = createSaleSchema.parse({
        customerId: values.customerId,
        custMobile: values.custMobile,
        purchaseCode: values.purchaseCode,
        remark: values.remark,
        lines: values.lines.map((line) => ({ itemId: line.itemId, qty: line.qty, discountRate: line.discountRate })),
        payments: buildWholesalePayments({ total: total.totAmt, ...choice }),
        overrideToken,
      });
      const created = await createWholesaleInvoice(body, crypto.randomUUID());
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
      await queryClient.invalidateQueries({ queryKey: ['customers', 'credit'] });
      toast.success(t.done(created.invoice.invcNo));
      setDone(created.invoice);
    } catch (caught) {
      const limit = creditLimitDetails(caught);
      if (limit) setOverrideFor({ details: limit, values });
      else setError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setSaving(false);
    }
  };

  const submit = form.handleSubmit(
    (values) => send(values),
    () => setError(t.validationError),
  );

  return (
    <Can permission={PERMISSIONS.SALES_CREATE} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<FileText className="h-8 w-8" />} title={t.title} description={t.intro} />
        {done ? (
          <Card className="space-y-4 p-5">
            <p role="status" className="text-sm font-semibold text-emerald-700">
              {t.done(done.invcNo)}
            </p>
            <div className="flex gap-2">
              <Button icon={<Download className="h-4 w-4" />} onClick={() => void deliverReceipt(done, 'download', 'A4').catch((caught: Error) => toast.error(caught.message))}>
                {t.downloadA4}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setDone(null);
                  setChoice(defaultPaymentChoice);
                  form.reset({ customerId: '', custMobile: '', purchaseCode: '', remark: '', lines: [] });
                }}
              >
                {t.another}
              </Button>
            </div>
          </Card>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <Card className="space-y-5 p-4">
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                <span>
                  {t.customer} <span className="text-red-500">*</span>
                </span>
                <SearchSelect value={form.watch('customerId') ?? ''} onChange={(next) => form.setValue('customerId', next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })} options={[{ value: '', label: t.chooseCustomer }, ...(customers.data?.data.map((row) => ({ value: row.id, label: row.tin ? `${row.name} · ${row.tin}` : row.name })) ?? [])]} className="w-full" />
                {customer ? (
                  <span className="block text-xs text-slate-500">
                    {t.terms(customer.paymentTermDays)} · {t.priceGroup(customer.priceGroup)}
                  </span>
                ) : (
                  <span className="block text-xs text-slate-500">{t.customerRequired}</span>
                )}
              </label>
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                <span>{t.mobile}</span>
                <input type="tel" inputMode="tel" className="field-input w-full font-mono" maxLength={10} placeholder={customer?.mobile ?? '0788123456'} {...form.register('custMobile')} />
                <span className="block text-xs text-slate-500">{t.mobileHint}</span>
              </label>
              {(customer?.isBusiness || customer?.tin) && (
                <label className="block space-y-1 text-sm font-medium text-slate-700">
                  <span>{t.purchaseCode}</span>
                  <input className="field-input w-full font-mono" maxLength={6} {...form.register('purchaseCode')} />
                  <span className="block text-xs text-slate-500">{t.purchaseCodeHint}</span>
                </label>
              )}
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-800">{t.items}</h3>
                <LinesEditor
                  items={items.data?.data ?? []}
                  lines={lines}
                  onChange={(next) => form.setValue('lines', next, { shouldValidate: true })}
                  labels={t}
                />
              </div>
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                <span>{t.remark}</span>
                <textarea className="field-input w-full" rows={2} maxLength={400} {...form.register('remark')} />
              </label>
            </Card>
            <div className="space-y-4">
              <Card className="space-y-2 p-4">
                <p className="text-sm text-slate-600">{t.total}</p>
                <p className="font-mono text-2xl font-bold text-slate-900">
                  {pricing ? t.pricing : total ? `${money(total.totAmt)} RWF` : '—'}
                </p>
                {total && (
                  <p className="text-xs text-slate-500">
                    {t.vat}: {money(total.totTaxAmt)}
                  </p>
                )}
              </Card>
              {total && (
                <PaymentPanel
                  total={total.totAmt}
                  saleDay={toKigaliIsoDate()}
                  termDays={customer?.paymentTermDays ?? 0}
                  methods={methods.data ?? [{ cd: '01', name: 'CASH' }]}
                  choice={choice}
                  onChange={setChoice}
                  credit={credit.data}
                  creditLoading={credit.isLoading}
                />
              )}
              {approvedBy && <p className="text-xs text-emerald-700">{en.sales.override.approvedBy(approvedBy)}</p>}
              {error && <ErrorState message={error} />}
              <Button type="submit" size="lg" className="w-full" disabled={saving || !total}>
                {saving ? t.creating : t.create}
              </Button>
            </div>
          </form>
        )}
      </div>
      <CreditOverrideDialog
        details={overrideFor?.details ?? null}
        onClose={() => setOverrideFor(null)}
        onApproved={(token, managerName) => {
          const pending = overrideFor;
          setOverrideFor(null);
          setApprovedBy(managerName);
          if (pending) void send(pending.values, token);
        }}
      />
    </Can>
  );
}
