import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Hash } from 'lucide-react';
import type { ReceiptCountersDto } from '@cmsr/shared';
import { Card, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';

const t = en.receiptCounters;

/**
 * Settings › Devices: receipt counters mirrored from the VSDC (CMSR-60): last number per label and the
 * total counter, with the last mismatch (the VSDC number wins) when there was one.
 */
export function ReceiptCountersPanel({ deviceId }: { deviceId: string }) {
  const counters = useQuery({
    queryKey: ['receipts', 'counters', deviceId],
    queryFn: () => api.get<ReceiptCountersDto>(`/api/v1/receipts/counters?deviceId=${deviceId}`),
  });
  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center gap-2">
        <Hash className="h-5 w-5 text-brand-600" aria-hidden />
        <h2 className="text-base font-semibold">{t.title}</h2>
      </div>
      <p className="text-sm text-slate-600">{t.intro}</p>
      {counters.isLoading && <LoadingState />}
      {counters.isError && <ErrorState message={counters.error.message} onRetry={() => void counters.refetch()} />}
      {counters.data && (
        <>
          {counters.data.lastMismatch && (
            <p role="alert" className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {t.mismatch(counters.data.lastMismatch.label, new Date(counters.data.lastMismatch.at).toLocaleString('en-GB', { timeZone: 'Africa/Kigali' }), counters.data.lastMismatch.note)}
            </p>
          )}
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                <th className="rounded-l-lg px-3 py-2">{t.label}</th>
                <th className="px-3 py-2">{t.meaning}</th>
                <th className="rounded-r-lg px-3 py-2 text-right">{t.last}</th>
              </tr>
            </thead>
            <tbody>
              {counters.data.labels.map((row) => (
                <tr key={row.label} className="border-b border-slate-100">
                  <td className="px-3 py-2 font-mono font-semibold">{row.label}</td>
                  <td className="px-3 py-2 text-slate-600">{t.labels[row.label as keyof typeof t.labels] ?? row.label}</td>
                  <td className="px-3 py-2 text-right font-mono">{row.lastNo}</td>
                </tr>
              ))}
              <tr>
                <td className="px-3 py-2 font-semibold" colSpan={2}>
                  {t.total}
                </td>
                <td className="px-3 py-2 text-right font-mono font-semibold" data-testid="total-counter">
                  {counters.data.total}
                </td>
              </tr>
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}
