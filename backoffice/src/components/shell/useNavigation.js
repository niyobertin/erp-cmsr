import { useMemo } from 'react';
import { ADMIN_ROLE_NAME, PERMISSIONS } from '@cmsr/shared';
import { useAuth } from '../../features/auth/useAuth.js';
import { useServiceStatus } from '../../features/service-mode/api.js';
import { NAVIGATION, visibleNavigation } from './navigation.js';
/** The navigation the signed-in user may see; "Service mode" only for an Admin while the server has it enabled (CMSR-21). */
export function useVisibleNavigation() {
    const { user } = useAuth();
    const eligible = user?.roleName === ADMIN_ROLE_NAME && (user.permissions ?? []).includes(PERMISSIONS.SETTINGS_MANAGE);
    const status = useServiceStatus(eligible);
    const enabled = eligible && status.data?.enabled === true;
    return useMemo(() => visibleNavigation(NAVIGATION, new Set(user?.permissions ?? []), enabled), [user?.permissions, enabled]);
}
//# sourceMappingURL=useNavigation.js.map