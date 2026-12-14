import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Loader2 } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/shell/AppShell.js';
import { Logo } from './components/shell/Logo.js';
import { AuditLogPage } from './features/audit/AuditLogPage.js';
import { ChangePasswordPage } from './features/auth/ChangePasswordPage.js';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage.js';
import { LoginPage } from './features/auth/LoginPage.js';
import { SignupPage } from './features/auth/SignupPage.js';
import { VerifyEmailPage } from './features/auth/VerifyEmailPage.js';
import { useAuth } from './features/auth/useAuth.js';
import { DashboardPage } from './features/dashboard/DashboardPage.js';
import { RolesPage } from './features/roles/RolesPage.js';
import { UsersPage } from './features/users/UsersPage.js';
import { CategoriesPage } from './features/categories/CategoriesPage.js';
import { ItemsPage } from './features/items/ItemsPage.js';
import { CustomersPage } from './features/customers/CustomersPage.js';
import { SuppliersPage } from './features/suppliers/SuppliersPage.js';
import { JournalPage } from './features/journal/JournalPage.js';
import { PosPage, TrainingPosPage } from './features/pos/PosPage.js';
import { InvoicesPage } from './features/sales/InvoicesPage.js';
import { TrainingDocumentsPage } from './features/sales/TrainingDocumentsPage.js';
import { AdjustmentsPage } from './features/inventory/AdjustmentsPage.js';
import { ProcessingPage } from './features/inventory/ProcessingPage.js';
import { StockBalancesPage } from './features/inventory/StockBalancesPage.js';
import { StockMovementsPage } from './features/inventory/StockMovementsPage.js';
import { CompaniesPage } from './features/organisation/CompaniesPage.js';
import { CompanyDetailPage } from './features/organisation/CompanyDetailPage.js';
import { DeviceInitializationPage } from './features/devices/DeviceInitializationPage.js';
import { ServiceModePage } from './features/service-mode/ServiceModePage.js';
import { SystemSettingsPage } from './features/settings/SystemSettingsPage.js';
import { PrintersPage } from './features/printers/PrintersPage.js';
import { RraDataPage } from './features/rra/RraDataPage.js';
import { SyncQueuePage } from './features/rra/SyncQueuePage.js';
import { NoticesPage } from './features/notices/NoticesPage.js';
import { SetupWizardPage } from './features/setup/SetupWizardPage.js';
import { needsOrganisation, needsSetup, setupSkip } from './features/setup/needsSetup.js';
import { CreateOrganisationPage } from './features/onboarding/CreateOrganisationPage.js';
export function App() {
    const { status, user } = useAuth();
    const { pathname } = useLocation();
    if (status === 'loading') {
        return (_jsxs("div", { className: "flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas", children: [_jsx(Logo, { tone: "dark" }), _jsx(Loader2, { className: "h-5 w-5 animate-spin text-brand-600", "aria-hidden": true })] }));
    }
    if (status === 'anonymous') {
        return (_jsxs(Routes, { children: [_jsx(Route, { path: "login", element: _jsx(LoginPage, {}) }), _jsx(Route, { path: "signup", element: _jsx(SignupPage, {}) }), _jsx(Route, { path: "verify-email", element: _jsx(VerifyEmailPage, {}) }), _jsx(Route, { path: "forgot-password", element: _jsx(ForgotPasswordPage, {}) }), _jsx(Route, { path: "*", element: _jsx(LoginPage, {}) })] }));
    }
    // A newly signed-up user has no role and no branch: they create their organisation first.
    if (needsOrganisation(user))
        return _jsx(CreateOrganisationPage, {});
    // An administrator reset the password (temporary password): the user chooses their own first.
    if (user?.mustChangePassword)
        return _jsx(ChangePasswordPage, {});
    // Leaving the sign-in screens after signing in.
    if (['/login', '/signup', '/verify-email', '/forgot-password'].includes(pathname))
        return _jsx(Navigate, { to: "/", replace: true });
    // First run: an administrator with no working branch goes to the setup wizard (unless skipped).
    if (needsSetup(user) && !setupSkip.isSkipped() && pathname !== '/setup')
        return _jsx(Navigate, { to: "/setup", replace: true });
    return (_jsx(Routes, { children: _jsxs(Route, { element: _jsx(AppShell, {}), children: [_jsx(Route, { index: true, element: _jsx(DashboardPage, {}) }), _jsx(Route, { path: "sales/pos", element: _jsx(PosPage, {}) }), _jsx(Route, { path: "sales/training", element: _jsx(TrainingPosPage, {}) }), _jsx(Route, { path: "sales/training-documents", element: _jsx(TrainingDocumentsPage, {}) }), _jsx(Route, { path: "notices", element: _jsx(NoticesPage, {}) }), _jsx(Route, { path: "customers", element: _jsx(CustomersPage, {}) }), _jsx(Route, { path: "purchases/suppliers", element: _jsx(SuppliersPage, {}) }), _jsx(Route, { path: "reports/journal", element: _jsx(JournalPage, {}) }), _jsx(Route, { path: "sales/new", element: _jsx(Navigate, { to: "/sales/pos", replace: true }) }), _jsx(Route, { path: "sales/invoices", element: _jsx(InvoicesPage, {}) }), _jsx(Route, { path: "catalogue/items", element: _jsx(ItemsPage, {}) }), _jsx(Route, { path: "catalogue/categories", element: _jsx(CategoriesPage, {}) }), _jsx(Route, { path: "inventory/balances", element: _jsx(StockBalancesPage, {}) }), _jsx(Route, { path: "inventory/movements", element: _jsx(StockMovementsPage, {}) }), _jsx(Route, { path: "inventory/adjustments", element: _jsx(AdjustmentsPage, {}) }), _jsx(Route, { path: "inventory/processing", element: _jsx(ProcessingPage, {}) }), _jsx(Route, { path: "users", element: _jsx(UsersPage, {}) }), _jsx(Route, { path: "settings/roles", element: _jsx(RolesPage, {}) }), _jsx(Route, { path: "audit-logs", element: _jsx(AuditLogPage, {}) }), _jsx(Route, { path: "settings/companies", element: _jsx(CompaniesPage, {}) }), _jsx(Route, { path: "settings/companies/:companyId", element: _jsx(CompanyDetailPage, {}) }), _jsx(Route, { path: "settings/devices/:deviceId", element: _jsx(DeviceInitializationPage, {}) }), _jsx(Route, { path: "settings/system", element: _jsx(SystemSettingsPage, {}) }), _jsx(Route, { path: "settings/service-mode", element: _jsx(ServiceModePage, {}) }), _jsx(Route, { path: "settings/printers", element: _jsx(PrintersPage, {}) }), _jsx(Route, { path: "settings/rra-data", element: _jsx(RraDataPage, {}) }), _jsx(Route, { path: "settings/rra-sync-queue", element: _jsx(SyncQueuePage, {}) }), _jsx(Route, { path: "setup", element: _jsx(SetupWizardPage, {}) }), _jsx(Route, { path: "*", element: _jsx(Navigate, { to: "/", replace: true }) })] }) }));
}
//# sourceMappingURL=app.js.map