import { useQuery } from '@tanstack/react-query';
import type { FefoSuggestionDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

/** The batch a sale of this expiry-tracked item takes from first (earliest expiry that has not passed): CMSR-47 FEFO. */
export function FefoHint({ itemId }: { itemId: string }) {
  const suggestion = useQuery({
    queryKey: ['pos', 'fefo', itemId],
    queryFn: () => api.get<FefoSuggestionDto>(`/api/v1/pos/fefo-suggestion?itemId=${itemId}`),
    staleTime: 60_000,
  });
  const first = suggestion.data?.batches[0];
  if (!first) return null;
  const urgent = first.daysLeft !== null && first.daysLeft <= 30;
  return (
    <span className={urgent ? 'block text-[11px] font-semibold text-amber-700' : 'block text-[11px] text-slate-500'} data-testid="fefo-hint">
      Batch {first.batchNo}
      {first.expiryDate ? ` · expires ${first.expiryDate}` : ''}
    </span>
  );
}
