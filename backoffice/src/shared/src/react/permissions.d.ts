import type { ReactNode } from 'react';
import type { PermissionCode } from '../permissions.js';
/** Supplies the signed-in user's permission codes (from GET /auth/me) to usePermission and <Can>. */
export declare function PermissionProvider({ permissions, children }: {
    permissions: readonly string[];
    children: ReactNode;
}): import("react").JSX.Element;
/**
 * True when the user holds the code (or any of the codes). This only hides UI;
 * the API enforces every permission again.
 */
export declare function usePermission(code: PermissionCode | readonly PermissionCode[]): boolean;
/** Renders children only when the user holds the permission; otherwise renders `fallback` (default nothing). */
export declare function Can({ permission, children, fallback, }: {
    permission: PermissionCode | readonly PermissionCode[];
    children: ReactNode;
    fallback?: ReactNode;
}): import("react").JSX.Element;
