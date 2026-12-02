import { jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { createContext, useContext, useMemo } from 'react';
import { hasAnyPermission } from '../permissions.js';
const PermissionContext = createContext(new Set());
/** Supplies the signed-in user's permission codes (from GET /auth/me) to usePermission and <Can>. */
export function PermissionProvider({ permissions, children }) {
    const value = useMemo(() => new Set(permissions), [permissions]);
    return _jsx(PermissionContext.Provider, { value: value, children: children });
}
/**
 * True when the user holds the code (or any of the codes). This only hides UI;
 * the API enforces every permission again.
 */
export function usePermission(code) {
    const held = useContext(PermissionContext);
    return hasAnyPermission(held, typeof code === 'string' ? [code] : code);
}
/** Renders children only when the user holds the permission; otherwise renders `fallback` (default nothing). */
export function Can({ permission, children, fallback = null, }) {
    return _jsx(_Fragment, { children: usePermission(permission) ? children : fallback });
}
//# sourceMappingURL=permissions.js.map