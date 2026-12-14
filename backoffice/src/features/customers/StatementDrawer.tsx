import { Download, Wallet } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, PERMISSIONS, addDaysIso, toKigaliIsoDate, type CustomerDto } from '@cmsr/shared';
import { usePermission } from '@cmsr/shared/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useCustomerCredit } from '../sales/api.js';
import { RecordPaymentDialog } from '../payments/RecordPaymentDialog.js';
import { downloadPaymentReceipt } from '../payments/api.js';
import { downloadStatementPdf, useStatement } from './api.js';

const t = en.customers.statement;
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Customers › Statement (CMSR-40): credit card (limit, outstanding, available) and the running-balance statement. */
export function StatementDrawer({ customer, onClose }: { customer: CustomerDto | null; onClose: () => void }) {
  const today = toKigaliIsoDate();
  const [range, setRange] = useState({ from: addDaysIso(today, -90), to: today });
  const [downloading, setDownloading] = useState(false);
  const toast = useToast();
  const queryClient = useQueryClient();
  const canPay = usePermission(PERMISSIONS.SALES_CREATE);
  const [paying, setPaying] = useState(false);
  const id = customer?.id ?? null;
  const credit = useCustomerCredit(id);
  const statement = useStatement(id, range);

  const download = async () => {
    if (!customer) return;
    setDownloading(true);
    try {
      await downloadStatementPdf(customer, range);
    } catch (caught) {
      toast.error(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Drawer open={customer !== null} onClose={onClose} title={customer ? t.title(customer.name) : t.open} className="max-w-3xl">
      <div className="space-y-5 p-5">
        <Card className="grid gap-3 p-4 sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-500">{t.limit}</p>
            <p className="font-mono text-lg font-semibold">{credit.data ? money(credit.data.limit) : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t.outstanding}</p>
            <p className="font-mono text-lg font-semibold">{credit.data ? money(credit.data.outstanding) : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{t.available}</p>
            <p className="font-mono text-lg font-semibold text-emerald-700">{credit.data ? money(credit.data.available) : '—'}</p>
          </div>
        </Card>

        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>{t.from}</span>
            <input type="date" className="field-input" value={range.from} max={range.to} onChange={(event) => event.target.value && setRange({ ...range, from: event.target.value })} />
          </label>
          <label className="space-y-1 text-sm font-medium text-slate-700">
            <span>{t.to}</span>
            <input type="date" className="field-input" value={range.to} min={range.from} onChange={(event) => event.target.value && setRange({ ...range, to: event.target.value })} />
          </label>
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} disabled={downloading || !statement.data} onClick={() => void download()}>
            {t.download}
          </Button>
          {canPay && (
            <Button icon={<Wallet className="h-4 w-4" />} onClick={() => setPaying(true)}>
              {en.payments.record}
            </Button>
          )}
        </div>

        {statement.isLoading && <LoadingState />}
        {statement.isError && <ErrorState message={statement.error.message} onRetry={() => void statement.refetch()} />}
        {statement.data && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                  <th className="rounded-l-lg px-3 py-2">{t.columns.date}</th>
                  <th className="px-3 py-2">{t.columns.document}</th>
                  <th className="px-3 py-2">{t.columns.description}</th>
                  <th className="px-3 py-2 text-right">{t.columns.invoiced}</th>
                  <th className="px-3 py-2 text-right">{t.columns.credit}</th>
                  <th className="rounded-r-lg px-3 py-2 text-right">{t.columns.balance}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-100 font-semibold">
                  <td className="px-3 py-2" colSpan={5}>
                    {t.opening}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{money(statement.data.openingBalance)}</td>
                </tr>
                {statement.data.lines.map((line) => (
                  <tr key={`${line.reference}-${line.date}`} className="border-b border-slate-100">
                    <td className="whitespace-nowrap px-3 py-2">{line.date}</td>
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-brand-700">{line.reference}</td>
                    <td className="px-3 py-2">{line.description}</td>
                    <td className="px-3 py-2 text-right font-mono">{Number(line.debit) > 0 ? money(line.debit) : ''}</td>
                    <td className="px-3 py-2 text-right font-mono">{Number(line.credit) > 0 ? money(line.credit) : ''}</td>
                    <td className="px-3 py-2 text-right font-mono">{money(line.balance)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="px-3 py-2" colSpan={5}>
                    {t.closing}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{money(statement.data.closingBalance)}</td>
                </tr>
              </tbody>
            </table>
            {statement.data.lines.length === 0 && <EmptyState message={t.empty} />}
            <p className="mt-3 text-xs text-slate-500">{t.note}</p>
          </div>
        )}
      </div>
      {paying && (
        <RecordPaymentDialog
          partyType="CUSTOMER"
          partyId={id}
          onClose={() => setPaying(false)}
          onRecorded={(payment) => {
            setPaying(false);
            toast.success(en.payments.done(payment.paymentNo));
            void queryClient.invalidateQueries({ queryKey: ['customers'] });
            void queryClient.invalidateQueries({ queryKey: ['payments'] });
            void queryClient.invalidateQueries({ queryKey: ['invoices'] });
            void downloadPaymentReceipt(payment);
          }}
        />
      )}
    </Drawer>
  );
}
