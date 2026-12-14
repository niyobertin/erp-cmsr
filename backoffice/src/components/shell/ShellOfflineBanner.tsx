import { useVsdcStatus } from '@cmsr/shared/react';
import { useAuth } from '../../features/auth/useAuth.js';
import { api, session } from '../../lib/api.js';
import { OfflineBanner } from './OfflineBanner.js';

/** The 24-hour offline banner (CMSR-33) for the active branch's device, above every back-office page. */
export function ShellOfflineBanner() {
  const { user, activeBranchId } = useAuth();
  const { health } = useVsdcStatus({ api, getAccessToken: session.getAccessToken, enabled: Boolean(user), branchId: activeBranchId });
  return <OfflineBanner health={health} />;
}
