import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { hasAnyPermission } from '../permissions.js';
import type { PermissionCode } from '../permissions.js';

const PermissionContext = createContext<ReadonlySet<string>>(new Set());

/** Supplies the signed-in user's permission codes (from GET /auth/me) to usePermission and <Can>. */
export function PermissionProvider({ permissions, children }: { permissions: readonly string[]; children: ReactNode }) {
  const value = useMemo(() => new Set(permissions), [permissions]);
  return <PermissionContext.Provider value={value}>{children}</PermissionContext.Provider>;
}

/**
 * True when the user holds the code (or any of the codes). This only hides UI;
 * the API enforces every permission again.
 */
export function usePermission(code: PermissionCode | readonly PermissionCode[]): boolean {
  const held = useContext(PermissionContext);
  return hasAnyPermission(held, typeof code === 'string' ? [code] : code);
}

/** Renders children only when the user holds the permission; otherwise renders `fallback` (default nothing). */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: PermissionCode | readonly PermissionCode[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return <>{usePermission(permission) ? children : fallback}</>;
}
