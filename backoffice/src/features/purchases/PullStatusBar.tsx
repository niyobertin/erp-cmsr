import { useQuery } from '@tanstack/react-query';
import { CloudDownload, RefreshCw } from 'lucide-react';
import type { RraPullStatusDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';

const t = en.purchases.pull;

/** "20261215183000" → "2026-12-15 18:30:00". */
export const formatReqDt = (value: string) => (/^\d{14}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)} ${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}` : value);

/** Where the pull from RRA stands (purchases or imports) for the active branch. */
export function usePullStatus(kind: 'purchases' | 'imports') {
  const { activeBranchId } = useAuth();
  return useQuery({
    queryKey: [kind === 'purchases' ? 'purchases' : 'imports', activeBranchId, 'pull-status'],
    queryFn: () => api.get<RraPullStatusDto>(kind === 'purchases' ? '/api/v1/purchases/incoming/sync-state' : '/api/v1/imports/sync-state'),
    enabled: Boolean(activeBranchId),
    staleTime: 10_000,
  });
}

const stamp = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/**
 * "Last request date" of the pull from RRA, with an optional Pull button. The request date is what RRA is asked from
 * next time: it moves forward only when a pull succeeds.
 */
export function PullStatusBar({ kind, onPull, pulling }: { kind: 'purchases' | 'imports'; onPull?: () => void; pulling?: boolean }) {
  const status = usePullStatus(kind);
  const data = status.data;
  const valid = data && typeof data.lastReqDt === 'string';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-slate-50 px-4 py-2.5 text-sm text-slate-700" role="status">
      <CloudDownload className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
      {valid ? (
        <>
          <span className="whitespace-nowrap">
            {t.lastRequest}: <span className="font-mono font-semibold text-slate-900">{data.lastSyncAt ? formatReqDt(data.lastReqDt) : t.never}</span>
          </span>
          {data.lastSyncAt && <span className="whitespace-nowrap text-slate-500">{t.pulledAt(stamp(data.lastSyncAt))}</span>}
          {data.lastResultCd && data.lastResultCd !== '000' && data.lastResultCd !== '001' && <span className="whitespace-nowrap text-amber-700">{t.lastAnswer(data.lastResultCd, data.lastResultMsg)}</span>}
        </>
      ) : (
        <span className="text-slate-500">{status.isError ? t.unavailable : t.loading}</span>
      )}
      {onPull && (
        <Button className="ml-auto" size="sm" variant="secondary" icon={<RefreshCw className={pulling ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />} disabled={pulling} onClick={onPull}>
          {pulling ? t.pulling : t.pull}
        </Button>
      )}
    </div>
  );
}
