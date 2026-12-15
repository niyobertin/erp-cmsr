import {
  Percent,
  CalendarCheck,
  Network,
  Palmtree,
  UserCheck,
  UsersRound,
  FileBarChart,
  Lock,
  Banknote,
  Hourglass,
  BookOpen,
  ClipboardList,
  ArrowLeftRight,
  BarChart3,
  BookLock,
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  ClipboardEdit,
  Factory,
  FilePlus2,
  FileText,
  MonitorSmartphone,
  Handshake,
  Warehouse,
  Calculator,
  Boxes,
  FolderTree,
  Database,
  ListOrdered,
  LayoutDashboard,
  Megaphone,
  Building2,
  Package,
  Landmark,
  PackageOpen,
  Printer,
  Settings,
  Wrench,
  SlidersHorizontal,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Send,
  User,
  Users,
  UserCog,
  History,
  type LucideIcon,
  Scale,
  Inbox,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { ACCOUNTING_READ_PERMISSIONS, FINANCE_READ_PERMISSIONS, HR_READ_PERMISSIONS, HR_SELF_PERMISSIONS, PAYROLL_READ_PERMISSIONS, CASH_READ_PERMISSIONS, CUSTOMER_READ_PERMISSIONS, INVOICE_READ_PERMISSIONS, JOURNAL_PERMISSIONS, REPORT_READ_PERMISSIONS, PURCHASE_READ_PERMISSIONS, SALE_PERMISSIONS, SUPPLIER_READ_PERMISSIONS, ITEM_READ_PERMISSIONS, IMPORT_READ_PERMISSIONS, TRANSFER_READ_PERMISSIONS, STOCK_COUNT_READ_PERMISSIONS, XZ_READ_PERMISSIONS, DETAILED_REPORT_PERMISSIONS, PERMISSIONS as P, STOCK_READ_PERMISSIONS, type PermissionCode } from '@cmsr/shared';
import { en } from '../../i18n/en.js';

export type NavItem = {
  label: string;
  icon: LucideIcon;
  /** Route; absent for groups and for modules not built yet. */
  to?: string;
  /** Shown only to users holding any of these codes. */
  permission?: readonly PermissionCode[];
  /** Module arrives in a later CMSR step: shown disabled with a "Soon" tag. */
  soon?: boolean;
  /** Shown only when service mode is on and the user is an Admin (CMSR-21). */
  serviceMode?: boolean;
  /** Live count shown on the row (the RRA sync queue). */
  badge?: 'outbox' | 'notices';
  children?: NavItem[];
};

/** One navigation tree for the whole back office. Each module adds its routes here as it ships. */
export const NAVIGATION: NavItem[] = [
  { label: en.nav.dashboard, icon: LayoutDashboard, to: '/' },
  // Every signed-in user reads the company's RRA notices (CMSR-27).
  { label: en.notices.nav, icon: Megaphone, to: '/notices', badge: 'notices' },
  {
    label: en.nav.sales,
    icon: ShoppingCart,
    children: [
      { label: en.nav.pos, icon: MonitorSmartphone, to: '/sales/pos', permission: SALE_PERMISSIONS },
      { label: en.nav.training, icon: MonitorSmartphone, to: '/sales/training', permission: [P.SALES_TRAINING] },
      { label: en.nav.proformaPos, icon: FilePlus2, to: '/sales/proforma-pos', permission: SALE_PERMISSIONS },
      { label: en.nav.trainingDocuments, icon: FileText, to: '/sales/training-documents', permission: [P.SALES_TRAINING, P.AUDIT_VIEW] },
      { label: en.nav.invoices, icon: FileText, to: '/sales/invoices', permission: INVOICE_READ_PERMISSIONS },
      { label: en.nav.newInvoice, icon: FileText, to: '/sales/new', permission: SALE_PERMISSIONS },
      { label: en.nav.salesOrders, icon: FileText, to: '/sales/orders', permission: INVOICE_READ_PERMISSIONS },
      { label: en.nav.proformas, icon: FileText, to: '/sales/proformas', permission: INVOICE_READ_PERMISSIONS },
      { label: en.nav.cash, icon: Wallet, to: '/sales/cash', permission: CASH_READ_PERMISSIONS },
    ],
  },
  { label: en.nav.customers, icon: Users, to: '/customers', permission: CUSTOMER_READ_PERMISSIONS },
  {
    label: en.nav.catalogue,
    icon: Boxes,
    children: [
      {
        label: en.nav.items,
        icon: Package,
        to: '/catalogue/items',
        permission: ITEM_READ_PERMISSIONS,
      },
      {
        label: en.nav.categories,
        icon: FolderTree,
        to: '/catalogue/categories',
        permission: ITEM_READ_PERMISSIONS,
      },
    ],
  },
  {
    label: en.nav.inventory,
    icon: Warehouse,
    children: [
      { label: en.inventory.nav.balances, icon: Warehouse, to: '/inventory/balances', permission: STOCK_READ_PERMISSIONS },
      { label: en.inventory.nav.movements, icon: ArrowLeftRight, to: '/inventory/movements', permission: STOCK_READ_PERMISSIONS },
      { label: en.inventory.nav.adjustments, icon: ClipboardEdit, to: '/inventory/adjustments', permission: STOCK_READ_PERMISSIONS },
      { label: en.inventory.nav.processing, icon: Factory, to: '/inventory/processing', permission: STOCK_READ_PERMISSIONS },
      { label: en.inventory.nav.transfers, icon: Send, to: '/inventory/transfers', permission: TRANSFER_READ_PERMISSIONS },
      { label: en.inventory.nav.counts, icon: ClipboardCheck, to: '/inventory/counts', permission: STOCK_COUNT_READ_PERMISSIONS },
      { label: en.inventory.nav.expiry, icon: CalendarClock, to: '/inventory/expiry', permission: STOCK_COUNT_READ_PERMISSIONS },
      { label: en.inventory.nav.closing, icon: CalendarDays, to: '/inventory/closing', permission: STOCK_COUNT_READ_PERMISSIONS },
      { label: en.inventory.nav.low, icon: AlertTriangle, to: '/inventory/low', permission: STOCK_COUNT_READ_PERMISSIONS },
    ],
  },
  {
    label: en.nav.purchases,
    icon: Truck,
    children: [
      // Purchase orders and imports arrive in steps 48–52.
      { label: en.nav.purchaseList, icon: ShoppingBag, to: '/purchases', permission: PURCHASE_READ_PERMISSIONS },
      { label: en.nav.incomingPurchases, icon: Inbox, to: '/purchases/incoming', permission: PURCHASE_READ_PERMISSIONS },
      { label: en.nav.imports, icon: PackageOpen, to: '/purchases/imports', permission: IMPORT_READ_PERMISSIONS },
      { label: en.nav.suppliers, icon: Handshake, to: '/purchases/suppliers', permission: SUPPLIER_READ_PERMISSIONS },
    ],
  },
  {
    label: en.nav.accounting,
    icon: Calculator,
    children: [
      { label: en.accounting.nav.accounts, icon: BookOpen, to: '/accounting/accounts', permission: ACCOUNTING_READ_PERMISSIONS },
      { label: en.accounting.nav.journal, icon: ClipboardList, to: '/accounting/journal', permission: ACCOUNTING_READ_PERMISSIONS },
      { label: en.accounting.nav.rules, icon: SlidersHorizontal, to: '/accounting/rules', permission: ACCOUNTING_READ_PERMISSIONS },
      { label: en.accounting.nav.trialBalance, icon: FileBarChart, to: '/accounting/trial-balance', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.profitLoss, icon: TrendingUp, to: '/accounting/profit-loss', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.balanceSheet, icon: Scale, to: '/accounting/balance-sheet', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.periods, icon: Lock, to: '/accounting/periods', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.ar, icon: Hourglass, to: '/accounting/ar-ageing', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.ap, icon: Hourglass, to: '/accounting/ap-ageing', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.expenses, icon: Banknote, to: '/accounting/expenses', permission: FINANCE_READ_PERMISSIONS },
      { label: en.accounting.nav.bank, icon: Landmark, to: '/accounting/bank', permission: FINANCE_READ_PERMISSIONS },
    ],
  },
  {
    label: en.nav.hr,
    icon: UsersRound,
    children: [
      { label: en.hr.nav.employees, icon: Users, to: '/hr/employees', permission: HR_READ_PERMISSIONS },
      { label: en.hr.nav.departments, icon: Network, to: '/hr/departments', permission: HR_READ_PERMISSIONS },
      { label: en.hr.nav.attendance, icon: CalendarCheck, to: '/hr/attendance', permission: HR_READ_PERMISSIONS },
      { label: en.hr.nav.leave, icon: Palmtree, to: '/hr/leave', permission: HR_READ_PERMISSIONS },
      { label: en.hr.nav.mine, icon: UserCheck, to: '/hr/me', permission: HR_SELF_PERMISSIONS },
    ],
  },
  {
    label: en.nav.payroll,
    icon: Wallet,
    children: [
      { label: en.payroll.nav.runs, icon: Banknote, to: '/payroll/runs', permission: PAYROLL_READ_PERMISSIONS },
      { label: en.payroll.nav.rates, icon: Percent, to: '/payroll/rates', permission: PAYROLL_READ_PERMISSIONS },
    ],
  },
  {
    label: en.nav.reports,
    icon: BarChart3,
    children: [
      { label: en.nav.dailyReports, icon: FileText, to: '/reports/daily', permission: XZ_READ_PERMISSIONS },
      { label: en.nav.plu, icon: BarChart3, to: '/reports/plu', permission: XZ_READ_PERMISSIONS },
      { label: en.nav.detailedReports, icon: FileText, to: '/reports/detailed', permission: DETAILED_REPORT_PERMISSIONS },
      { label: en.nav.stockValuation, icon: Scale, to: '/reports/stock-valuation', permission: REPORT_READ_PERMISSIONS },
      { label: en.nav.margin, icon: TrendingUp, to: '/reports/margin', permission: REPORT_READ_PERMISSIONS },
      { label: en.nav.journal, icon: BookLock, to: '/reports/journal', permission: JOURNAL_PERMISSIONS },
    ],
  },
  {
    label: en.nav.usersAccess,
    icon: UserCog,
    children: [
      { label: en.nav.users, icon: User, to: '/users', permission: [P.USERS_MANAGE, P.AUDIT_VIEW] },
      {
        label: en.nav.roles,
        icon: ShieldCheck,
        to: '/settings/roles',
        permission: [P.SETTINGS_MANAGE],
      },
      { label: en.nav.auditTrail, icon: History, to: '/audit-logs', permission: [P.AUDIT_VIEW] },
    ],
  },
  {
    label: en.nav.settings,
    icon: Settings,
    children: [
      {
        label: en.nav.organisation,
        icon: Building2,
        to: '/settings/companies',
        permission: [P.SETTINGS_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.nav.systemSettings,
        icon: SlidersHorizontal,
        to: '/settings/system',
        permission: [P.SETTINGS_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.nav.printers,
        icon: Printer,
        to: '/settings/printers',
        permission: [P.SETTINGS_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.nav.bankAccounts,
        icon: Landmark,
        to: '/settings/bank-accounts',
        permission: [P.ACCOUNTING_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.nav.backups,
        icon: Database,
        to: '/settings/backups',
        permission: [P.SETTINGS_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.nav.auditOverview,
        icon: FileText,
        to: '/settings/audit-overview',
        permission: [P.AUDIT_VIEW, P.SETTINGS_MANAGE],
      },
      {
        label: en.nav.auditTables,
        icon: Database,
        to: '/settings/audit-tables',
        permission: [P.AUDIT_VIEW, P.SETTINGS_MANAGE],
      },
      {
        label: en.nav.serviceMode,
        icon: Wrench,
        to: '/settings/service-mode',
        permission: [P.SETTINGS_MANAGE],
        serviceMode: true,
      },
      {
        label: en.rra.nav.data,
        icon: Database,
        to: '/settings/rra-data',
        permission: [P.SETTINGS_MANAGE, P.AUDIT_VIEW],
      },
      {
        label: en.rra.nav.syncQueue,
        icon: ListOrdered,
        to: '/settings/rra-sync-queue',
        permission: [P.SETTINGS_MANAGE, P.REPORTS_ALL, P.AUDIT_VIEW],
        badge: 'outbox',
      },
    ],
  },
];

/** Keeps only the items the user may see; groups with no visible children disappear. */
export function visibleNavigation(items: NavItem[], held: ReadonlySet<string>, serviceModeOn = false): NavItem[] {
  return items.flatMap((item) => {
    if (item.permission && !item.permission.some((code) => held.has(code))) return [];
    if (item.serviceMode && !serviceModeOn) return [];
    if (!item.children) return [item];
    const children = visibleNavigation(item.children, held, serviceModeOn);
    return children.length ? [{ ...item, children }] : [];
  });
}

/** Pages the user can open, flattened for search. */
export function destinations(
  items: NavItem[],
  parent?: string,
): { label: string; path: string; to: string; icon: LucideIcon }[] {
  return items.flatMap((item) => [
    ...(item.to && !item.soon
      ? [
          {
            label: item.label,
            path: parent ? `${parent} › ${item.label}` : item.label,
            to: item.to,
            icon: item.icon,
          },
        ]
      : []),
    ...(item.children ? destinations(item.children, item.label) : []),
  ]);
}
