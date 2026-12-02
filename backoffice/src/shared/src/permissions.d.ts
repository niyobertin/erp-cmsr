/**
 * Permission codes (CMSR-23). Every API route declares the codes it accepts with
 * `requirePermission(...)`; roles are rows in the database that hold any set of these codes,
 * so custom roles need no code change. Adding a *new code* is a code change (seed + route).
 */
export declare const PERMISSIONS: {
    readonly SETTINGS_MANAGE: "settings.manage";
    readonly USERS_MANAGE: "users.manage";
    readonly ITEMS_MANAGE: "items.manage";
    readonly SALES_CREATE: "sales.create";
    readonly SALES_REFUND: "sales.refund";
    readonly SALES_COPY: "sales.copy";
    readonly SALES_TRAINING: "sales.training";
    readonly SALES_DISCOUNT_OVERRIDE: "sales.discount.override";
    readonly PURCHASES_MANAGE: "purchases.manage";
    readonly IMPORTS_MANAGE: "imports.manage";
    readonly STOCK_ADJUST: "stock.adjust";
    readonly STOCK_TRANSFER: "stock.transfer";
    readonly CASH_SHIFT: "cash.shift";
    readonly CASH_MOVEMENT: "cash.movement";
    readonly ACCOUNTING_MANAGE: "accounting.manage";
    readonly REPORTS_XZ: "reports.xz";
    readonly REPORTS_ALL: "reports.all";
    readonly AUDIT_VIEW: "audit.view";
};
export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export declare const PERMISSION_CODES: [PermissionCode, ...PermissionCode[]];
export declare const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string>;
/** Area of a code, used to group the permission matrix in the UI: "sales.discount.override" -> "sales". */
export declare function permissionArea(code: PermissionCode): string;
export declare const SYSTEM_ROLE_NAMES: readonly ["Admin", "Manager", "Cashier", "StockKeeper", "Accountant", "Auditor"];
export type SystemRoleName = (typeof SYSTEM_ROLE_NAMES)[number];
/** The role that is read-only everywhere: any non-GET request from it is rejected by the API. */
export declare const AUDITOR_ROLE_NAME: SystemRoleName;
/** The role that always holds every code and cannot be edited, so nobody can lock themselves out. */
export declare const ADMIN_ROLE_NAME: SystemRoleName;
/**
 * Default matrix (design doc §8). Seeded idempotently; afterwards roles other than Admin
 * can be edited in Settings > Roles.
 * - Cashier holds reports.xz for the X report only. Restricting Z to other roles is enforced by the
 *   reports step, which owns the X/Z endpoints.
 * - Accountant gets reports.all but not reports.xz: the Z report closes the fiscal day at the till,
 *   which is not an accounting task (safer for fiscal compliance).
 * - Auditor gets read-only codes; the API also rejects every write from the Auditor role.
 */
export declare const SYSTEM_ROLES: Record<SystemRoleName, {
    description: string;
    permissions: PermissionCode[];
}>;
/** True when the held codes include at least one of the required codes. */
export declare function hasAnyPermission(held: Iterable<string>, required: readonly PermissionCode[]): boolean;
