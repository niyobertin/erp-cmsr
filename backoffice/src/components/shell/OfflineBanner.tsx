import { AlertTriangle, WifiOff } from 'lucide-react';
import type { VsdcHealthDto } from '@cmsr/shared';
import { en } from '../../i18n/en.js';

const t = en.offlineWatch;

/**
 * 24-hour offline watch (CMSR-33, T27): amber from 20 h without RRA contact, with the time left before the 24-hour rule
 * blocks sales; red once sales are blocked. Shown above every page and on the full-screen till.
 */
export function OfflineBanner({ health }: { health: VsdcHealthDto | null }) {
  if (!health) return null;
  if (health.salesBlockedReason) {
    return (
      <div role="alert" data-testid="offline-blocked-banner" className="flex items-start gap-3 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">
        <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{t.blocked}</span>
      </div>
    );
  }
  if (!health.offlineWarning || health.hoursSinceRraContact === null || health.hoursSinceRraContact === undefined) return null;
  return (
    <div role="status" data-testid="offline-warning-banner" className="flex items-start gap-3 bg-amber-500 px-4 py-2.5 text-sm font-semibold text-amber-950">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        {t.warning(health.hoursSinceRraContact)}
        {health.hoursUntilBlock !== null && health.hoursUntilBlock !== undefined ? ` ${t.countdown(t.left(health.hoursUntilBlock))}` : ''}
      </span>
    </div>
  );
}
