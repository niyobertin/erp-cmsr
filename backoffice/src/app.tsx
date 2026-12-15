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
import { PosPage, ProformaPosPage, TrainingPosPage } from './features/pos/PosPage.js';
import { CashPage } from './features/cash/CashPage.js';
import { InvoicesPage } from './features/sales/InvoicesPage.js';
import { TrainingDocumentsPage } from './features/sales/TrainingDocumentsPage.js';
import { MarginPage } from './features/reports/MarginPage.js';
import { DailyReportsPage } from './features/reports/DailyReportsPage.js';
import { PluReportPage } from './features/reports/PluReportPage.js';
import { DetailedReportsPage } from './features/reports/DetailedReportsPage.js';
import { StockValuationPage } from './features/reports/StockValuationPage.js';
import { PurchasesPage } from './features/purchases/PurchasesPage.js';
import { IncomingPurchasesPage } from './features/purchases/IncomingPurchasesPage.js';
import { ImportsPage } from './features/imports/ImportsPage.js';
import { BalanceSheetPage, PeriodsPage, ProfitLossPage, TrialBalancePage } from './features/accounting/StatementsPages.js';
import { AgeingPage } from './features/accounting/AgeingPage.js';
import { BankReconciliationPage } from './features/accounting/BankReconciliationPage.js';
import { DepartmentsPage, AttendancePage, LeavePage, MyHrPage } from './features/hr/TimePages.js';
import { EmployeesPage } from './features/hr/EmployeesPage.js';
import { EmployeeProfilePage } from './features/hr/EmployeeProfilePage.js';
import { RunsPage } from './features/payroll/RunsPage.js';
import { RunDetailPage } from './features/payroll/RunDetailPage.js';
import { RatesPage } from './features/payroll/RatesPage.js';
import { ExpensesPage } from './features/accounting/ExpensesPage.js';
import { ChartOfAccountsPage } from './features/accounting/ChartOfAccountsPage.js';
import { JournalEntriesPage } from './features/accounting/JournalEntriesPage.js';
import { PostingRulesPage } from './features/accounting/PostingRulesPage.js';
import { BankAccountsPage } from './features/payments/BankAccountsPage.js';
import { SalesOrdersPage } from './features/sales/SalesOrdersPage.js';
import { WholesaleInvoicePage } from './features/sales/WholesaleInvoicePage.js';
import { ProformasPage } from './features/sales/ProformasPage.js';
import { AdjustmentsPage } from './features/inventory/AdjustmentsPage.js';
import { ProcessingPage } from './features/inventory/ProcessingPage.js';
import { TransfersPage } from './features/inventory/TransfersPage.js';
import { StockCountsPage } from './features/inventory/StockCountsPage.js';
import { ClosingStockPage, ExpiryPage, LowStockPage } from './features/inventory/StockReportsPages.js';
import { StockBalancesPage } from './features/inventory/StockBalancesPage.js';
import { StockMovementsPage } from './features/inventory/StockMovementsPage.js';
import { CompaniesPage } from './features/organisation/CompaniesPage.js';
import { CompanyDetailPage } from './features/organisation/CompanyDetailPage.js';
import { DeviceInitializationPage } from './features/devices/DeviceInitializationPage.js';
import { ServiceModePage } from './features/service-mode/ServiceModePage.js';
import { BackupsPage } from './features/backups/BackupsPage.js';
import { AuditOverviewPage, AuditTablesPage } from './features/audit-data/AuditPages.js';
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
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas">
        <Logo tone="dark" />
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden />
      </div>
    );
  }
  if (status === 'anonymous') {
    return (
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  // A newly signed-up user has no role and no branch: they create their organisation first.
  if (needsOrganisation(user)) return <CreateOrganisationPage />;
  // An administrator reset the password (temporary password): the user chooses their own first.
  if (user?.mustChangePassword) return <ChangePasswordPage />;
  // Leaving the sign-in screens after signing in.
  if (['/login', '/signup', '/verify-email', '/forgot-password'].includes(pathname))
    return <Navigate to="/" replace />;
  // First run: an administrator with no working branch goes to the setup wizard (unless skipped).
  if (needsSetup(user) && !setupSkip.isSkipped() && pathname !== '/setup')
    return <Navigate to="/setup" replace />;
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="sales/pos" element={<PosPage />} />
        <Route path="sales/training" element={<TrainingPosPage />} />
        <Route path="sales/proforma-pos" element={<ProformaPosPage />} />
        <Route path="sales/training-documents" element={<TrainingDocumentsPage />} />
        <Route path="sales/cash" element={<CashPage />} />
        <Route path="notices" element={<NoticesPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="purchases/suppliers" element={<SuppliersPage />} />
        <Route path="purchases/incoming" element={<IncomingPurchasesPage />} />
        <Route path="purchases/imports" element={<ImportsPage />} />
        <Route path="purchases" element={<PurchasesPage />} />
        <Route path="reports/journal" element={<JournalPage />} />
        <Route path="reports/stock-valuation" element={<StockValuationPage />} />
        <Route path="reports/margin" element={<MarginPage />} />
        <Route path="reports/daily" element={<DailyReportsPage />} />
        <Route path="reports/plu" element={<PluReportPage />} />
        <Route path="reports/detailed" element={<DetailedReportsPage />} />
        <Route path="sales/new" element={<WholesaleInvoicePage />} />
        <Route path="sales/orders" element={<SalesOrdersPage />} />
        <Route path="sales/invoices" element={<InvoicesPage />} />
        <Route path="sales/proformas" element={<ProformasPage />} />
        <Route path="catalogue/items" element={<ItemsPage />} />
        <Route path="catalogue/categories" element={<CategoriesPage />} />
        <Route path="inventory/balances" element={<StockBalancesPage />} />
        <Route path="inventory/movements" element={<StockMovementsPage />} />
        <Route path="inventory/adjustments" element={<AdjustmentsPage />} />
        <Route path="inventory/transfers" element={<TransfersPage />} />
        <Route path="inventory/counts" element={<StockCountsPage />} />
        <Route path="inventory/expiry" element={<ExpiryPage />} />
        <Route path="inventory/closing" element={<ClosingStockPage />} />
        <Route path="inventory/low" element={<LowStockPage />} />
        <Route path="inventory/processing" element={<ProcessingPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="settings/roles" element={<RolesPage />} />
        <Route path="audit-logs" element={<AuditLogPage />} />
        <Route path="settings/companies" element={<CompaniesPage />} />
        <Route path="settings/companies/:companyId" element={<CompanyDetailPage />} />
        <Route path="settings/devices/:deviceId" element={<DeviceInitializationPage />} />
        <Route path="settings/system" element={<SystemSettingsPage />} />
        <Route path="settings/service-mode" element={<ServiceModePage />} />
        <Route path="settings/backups" element={<BackupsPage />} />
        <Route path="settings/audit-overview" element={<AuditOverviewPage />} />
        <Route path="settings/audit-tables" element={<AuditTablesPage />} />
        <Route path="accounting/accounts" element={<ChartOfAccountsPage />} />
        <Route path="accounting/journal" element={<JournalEntriesPage />} />
        <Route path="accounting/rules" element={<PostingRulesPage />} />
        <Route path="accounting/trial-balance" element={<TrialBalancePage />} />
        <Route path="accounting/profit-loss" element={<ProfitLossPage />} />
        <Route path="accounting/balance-sheet" element={<BalanceSheetPage />} />
        <Route path="accounting/periods" element={<PeriodsPage />} />
        <Route path="accounting/ar-ageing" element={<AgeingPage kind="AR" />} />
        <Route path="accounting/ap-ageing" element={<AgeingPage kind="AP" />} />
        <Route path="accounting/expenses" element={<ExpensesPage />} />
        <Route path="accounting/bank" element={<BankReconciliationPage />} />
        <Route path="hr/employees" element={<EmployeesPage />} />
        <Route path="hr/employees/:id" element={<EmployeeProfilePage />} />
        <Route path="hr/departments" element={<DepartmentsPage />} />
        <Route path="hr/attendance" element={<AttendancePage />} />
        <Route path="hr/leave" element={<LeavePage />} />
        <Route path="hr/me" element={<MyHrPage />} />
        <Route path="payroll/runs" element={<RunsPage />} />
        <Route path="payroll/runs/:id" element={<RunDetailPage />} />
        <Route path="payroll/rates" element={<RatesPage />} />
        <Route path="settings/bank-accounts" element={<BankAccountsPage />} />
        <Route path="settings/printers" element={<PrintersPage />} />
        <Route path="settings/rra-data" element={<RraDataPage />} />
        <Route path="settings/rra-sync-queue" element={<SyncQueuePage />} />
        <Route path="setup" element={<SetupWizardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
