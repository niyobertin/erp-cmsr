import { ArrowLeftRight, BarChart3, BookLock, ClipboardEdit, Factory, FileText, MonitorSmartphone, Handshake, Warehouse, Calculator, Boxes, FolderTree, Database, ListOrdered, LayoutDashboard, Megaphone, Building2, Package, Printer, Settings, Wrench, SlidersHorizontal, ShieldCheck, ShoppingCart, Truck, User, Users, UserCog, History, } from 'lucide-react';
import { CUSTOMER_READ_PERMISSIONS, INVOICE_READ_PERMISSIONS, JOURNAL_PERMISSIONS, SALE_PERMISSIONS, SUPPLIER_READ_PERMISSIONS, ITEM_READ_PERMISSIONS, PERMISSIONS as P, STOCK_READ_PERMISSIONS } from '@cmsr/shared';
import { en } from '../../i18n/en.js';
/** One navigation tree for the whole back office. Each module adds its routes here as it ships. */
export const NAVIGATION = [
    { label: en.nav.dashboard, icon: LayoutDashboard, to: '/' },
    // Every signed-in user reads the company's RRA notices (CMSR-27).
    { label: en.notices.nav, icon: Megaphone, to: '/notices', badge: 'notices' },
    {
        label: en.nav.sales,
        icon: ShoppingCart,
        children: [
            { label: en.nav.pos, icon: MonitorSmartphone, to: '/sales/pos', permission: SALE_PERMISSIONS },
            { label: en.nav.training, icon: MonitorSmartphone, to: '/sales/training', permission: [P.SALES_TRAINING] },
            { label: en.nav.trainingDocuments, icon: FileText, to: '/sales/training-documents', permission: [P.SALES_TRAINING, P.AUDIT_VIEW] },
            { label: en.nav.invoices, icon: FileText, to: '/sales/invoices', permission: INVOICE_READ_PERMISSIONS },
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
        ],
    },
    {
        label: en.nav.purchases,
        icon: Truck,
        children: [
            // Purchases, the RRA purchase inbox and imports arrive in steps 46–52.
            { label: en.nav.suppliers, icon: Handshake, to: '/purchases/suppliers', permission: SUPPLIER_READ_PERMISSIONS },
        ],
    },
    {
        label: en.nav.accounting,
        icon: Calculator,
        soon: true,
        permission: [P.ACCOUNTING_MANAGE, P.AUDIT_VIEW],
    },
    {
        label: en.nav.reports,
        icon: BarChart3,
        children: [
            // X/Z, PLU and detailed reports arrive in steps 55–57.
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
export function visibleNavigation(items, held, serviceModeOn = false) {
    return items.flatMap((item) => {
        if (item.permission && !item.permission.some((code) => held.has(code)))
            return [];
        if (item.serviceMode && !serviceModeOn)
            return [];
        if (!item.children)
            return [item];
        const children = visibleNavigation(item.children, held, serviceModeOn);
        return children.length ? [{ ...item, children }] : [];
    });
}
/** Pages the user can open, flattened for search. */
export function destinations(items, parent) {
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
//# sourceMappingURL=navigation.js.map