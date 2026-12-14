import { Download, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiClientError, PERMISSIONS, addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { RecordPaymentDialog } from '../payments/RecordPaymentDialog.js';
import { downloadSupplierStatementPdf, useSupplierBalance, useSupplierStatement } from './api.js';

const t = en.suppliers.statementTab;
const money = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Supplier › Statement (CMSR-42): what we owe, the running balance of purchases, returns and payments, PDF and "Record payment". */
export function SupplierStatementTab({ supplierId }: { supplierId: string }) {
  const today = toKigaliIsoDate();
  const [range, setRange] = useState({ from: addDaysIso(today, -90), to: today });
  const [paying, setPaying] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const canPay = usePermission(PERMISSIONS.PURCHASES_MANAGE);
  const toast = useToast();
  const queryClient = useQueryClient();
  const balance = useSupplierBalance(supplierId);
  const statement = useSupplierStatement(supplierId, range);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadSupplierStatementPdf(supplierId, range);
    } catch (caught) {
      toast.error(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5 p-5">
      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <div>
          <p className="text-xs text-slate-500">{t.owed}</p>
          <p className="font-mono text-lg font-semibold">{balance.data ? money(balance.data.owed) : '—'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">{t.advance}</p>
          <p className="font-mono text-lg font-semibold">{balance.data ? money(balance.data.advance) : '—'}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">{t.balance}</p>
          <p className="font-mono text-lg font-semibold text-amber-700">{balance.data ? money(balance.data.balance) : '—'}</p>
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
                <th className="px-3 py-2 text-right">{t.columns.purchased}</th>
                <th className="px-3 py-2 text-right">{t.columns.reduced}</th>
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
                  <td className="px-3 py-2 text-right font-mono">{Number(line.purchased) > 0 ? money(line.purchased) : ''}</td>
                  <td className="px-3 py-2 text-right font-mono">{Number(line.reduced) > 0 ? money(line.reduced) : ''}</td>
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
      {paying && (
        <RecordPaymentDialog
          partyType="SUPPLIER"
          partyId={supplierId}
          onClose={() => setPaying(false)}
          onRecorded={(payment) => {
            setPaying(false);
            toast.success(en.payments.done(payment.paymentNo));
            void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            void queryClient.invalidateQueries({ queryKey: ['payments'] });
          }}
        />
      )}
    </div>
  );
}
