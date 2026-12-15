/**
 * Permission codes (CMSR-23). Every API route declares the codes it accepts with
 * `requirePermission(...)`; roles are rows in the database that hold any set of these codes,
 * so custom roles need no code change. Adding a *new code* is a code change (seed + route).
 */
export const PERMISSIONS = {
  SETTINGS_MANAGE: 'settings.manage',
  USERS_MANAGE: 'users.manage',
  ITEMS_MANAGE: 'items.manage',
  SALES_CREATE: 'sales.create',
  SALES_REFUND: 'sales.refund',
  SALES_COPY: 'sales.copy',
  SALES_TRAINING: 'sales.training',
  SALES_DISCOUNT_OVERRIDE: 'sales.discount.override',
  PURCHASES_MANAGE: 'purchases.manage',
  IMPORTS_MANAGE: 'imports.manage',
  STOCK_ADJUST: 'stock.adjust',
  STOCK_TRANSFER: 'stock.transfer',
  CASH_SHIFT: 'cash.shift',
  CASH_MOVEMENT: 'cash.movement',
  ACCOUNTING_MANAGE: 'accounting.manage',
  REPORTS_XZ: 'reports.xz',
  REPORTS_ALL: 'reports.all',
  AUDIT_VIEW: 'audit.view',
  HR_MANAGE: 'hr.manage',
  HR_VIEW: 'hr.view',
  HR_SELF: 'hr.self',
  PAYROLL_MANAGE: 'payroll.manage',
  PAYROLL_APPROVE: 'payroll.approve',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_CODES = Object.values(PERMISSIONS) as [PermissionCode, ...PermissionCode[]];

export const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string> = {
  'settings.manage': 'Manage company settings, devices and roles',
  'users.manage': 'Create users and assign roles and branches',
  'items.manage': 'Create and edit items and prices',
  'sales.create': 'Make normal sales',
  'sales.refund': 'Issue refunds (credit notes)',
  'sales.copy': 'Reprint receipts as copies',
  'sales.training': 'Use training mode (TS/TR receipts)',
  'sales.discount.override': 'Override discount limits',
  'purchases.manage': 'Record and approve purchases',
  'imports.manage': 'Process imported items',
  'stock.adjust': 'Adjust stock quantities',
  'stock.transfer': 'Transfer stock between branches',
  'cash.shift': 'Open and close cash shifts',
  'cash.movement': 'Record cash in and cash out',
  'accounting.manage': 'Manage accounts and journal entries',
  'reports.xz': 'Print X and Z reports',
  'reports.all': 'View all reports',
  'audit.view': 'View the audit trail (read-only access)',
  'hr.manage': 'Manage employees, contracts, attendance and leave (sees national IDs)',
  'hr.view': 'View employees, contracts, attendance and leave (national IDs masked)',
  'hr.self': 'Check in and out and ask for leave for oneself',
  'payroll.manage': 'Prepare payroll runs, adjust payslips and set statutory rates',
  'payroll.approve': 'Approve payroll runs (posts to the ledger) and mark them paid',
};

/** Area of a code, used to group the permission matrix in the UI: "sales.discount.override" -> "sales". */
export function permissionArea(code: PermissionCode): string {
  return code.split('.')[0] ?? code;
}

export const SYSTEM_ROLE_NAMES = ['Admin', 'Manager', 'Cashier', 'StockKeeper', 'Accountant', 'Auditor'] as const;
export type SystemRoleName = (typeof SYSTEM_ROLE_NAMES)[number];

/** The role that is read-only everywhere: any non-GET request from it is rejected by the API. */
export const AUDITOR_ROLE_NAME: SystemRoleName = 'Auditor';
/** The role that always holds every code and cannot be edited, so nobody can lock themselves out. */
export const ADMIN_ROLE_NAME: SystemRoleName = 'Admin';

const P = PERMISSIONS;
const except = (...excluded: PermissionCode[]) => PERMISSION_CODES.filter((code) => !excluded.includes(code));

/**
 * Default matrix (design doc §8). Seeded idempotently; afterwards roles other than Admin
 * can be edited in Settings > Roles.
 * - Cashier holds reports.xz for the X report only. Restricting Z to other roles is enforced by the
 *   reports step, which owns the X/Z endpoints.
 * - Accountant gets reports.all but not reports.xz: the Z report closes the fiscal day at the till,
 *   which is not an accounting task (safer for fiscal compliance).
 * - Auditor gets read-only codes; the API also rejects every write from the Auditor role.
 */
export const SYSTEM_ROLES: Record<SystemRoleName, { description: string; permissions: PermissionCode[] }> = {
  Admin: { description: 'Full access', permissions: [...PERMISSION_CODES] },
  Manager: {
    description: 'Everything except settings, users, accounting and payroll',
    permissions: except(P.SETTINGS_MANAGE, P.USERS_MANAGE, P.ACCOUNTING_MANAGE, P.PAYROLL_MANAGE, P.PAYROLL_APPROVE),
  },
  Cashier: {
    description: 'Sales, copies, training, cash and X report',
    permissions: [P.SALES_CREATE, P.SALES_COPY, P.SALES_TRAINING, P.CASH_SHIFT, P.CASH_MOVEMENT, P.REPORTS_XZ, P.HR_SELF],
  },
  StockKeeper: {
    description: 'Items, purchases, imports and stock',
    permissions: [P.ITEMS_MANAGE, P.PURCHASES_MANAGE, P.IMPORTS_MANAGE, P.STOCK_ADJUST, P.STOCK_TRANSFER, P.HR_SELF],
  },
  Accountant: { description: 'Accounting and reports', permissions: [P.ACCOUNTING_MANAGE, P.REPORTS_ALL, P.HR_VIEW, P.HR_SELF, P.PAYROLL_MANAGE] },
  Auditor: { description: 'Read-only access and the audit trail', permissions: [P.AUDIT_VIEW, P.REPORTS_ALL] },
};

/** True when the held codes include at least one of the required codes. */
export function hasAnyPermission(held: Iterable<string>, required: readonly PermissionCode[]): boolean {
  const set = held instanceof Set ? (held as Set<string>) : new Set(held);
  return required.some((code) => set.has(code));
}
