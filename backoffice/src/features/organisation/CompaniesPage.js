import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { BadgePercent, Building2, ChevronRight, Coins, GitBranch, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useCompanies } from './api.js';
import { CompanyFormDialog } from './CompanyFormDialog.js';
import { useToast } from '../../components/ui/feedback.js';
export function CompaniesPage() {
    const toast = useToast();
    const companies = useCompanies();
    const navigate = useNavigate();
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    const [creating, setCreating] = useState(false);
    const list = companies.data ?? [];
    const branchTotal = list.reduce((sum, company) => sum + company.branchCount, 0);
    const vatCount = list.filter((company) => company.vatRegistered).length;
    const currencies = [...new Set(list.map((company) => company.currency))].join(', ');
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Building2, { className: "h-8 w-8" }), title: en.org.title, description: en.org.intro, actions: canManage && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => setCreating(true), children: en.org.newCompany })) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4", children: [_jsx(StatCard, { tone: "blue", icon: _jsx(Building2, { className: "h-6 w-6" }), value: companies.data ? list.length : '—', label: en.org.stats.companies }), _jsx(StatCard, { tone: "green", icon: _jsx(GitBranch, { className: "h-6 w-6" }), value: companies.data ? branchTotal : '—', label: en.org.stats.branches }), _jsx(StatCard, { tone: "violet", icon: _jsx(BadgePercent, { className: "h-6 w-6" }), value: companies.data ? vatCount : '—', label: en.org.stats.vat }), _jsx(StatCard, { tone: "amber", icon: _jsx(Coins, { className: "h-6 w-6" }), value: currencies || '—', label: en.org.stats.currency })] }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden p-2", children: [companies.isLoading && _jsx(LoadingState, {}), companies.isError && (_jsx("div", { className: "p-2", children: _jsx(ErrorState, { onRetry: () => void companies.refetch() }) })), companies.data && list.length === 0 && _jsx(EmptyState, { message: en.org.empty }), list.length > 0 && (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full min-w-[720px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.org.columns.company }), _jsx("th", { className: "px-4 py-3", children: en.org.columns.tin }), _jsx("th", { className: "px-4 py-3 text-center", children: en.org.columns.branches }), _jsx("th", { className: "px-4 py-3 text-center", children: en.org.columns.vat }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: en.org.columns.actions })] }) }), _jsx("tbody", { children: list.map((company) => (_jsxs("tr", { onClick: () => navigate(`/settings/companies/${company.id}`), className: "cursor-pointer border-b border-slate-100 transition last:border-0 hover:bg-slate-50", children: [_jsxs("td", { className: "px-4 py-3", children: [_jsx("p", { className: "font-semibold text-slate-900", children: company.legalName }), _jsx("p", { className: "text-xs text-slate-500", children: company.tradeName })] }), _jsx("td", { className: "px-4 py-3", children: _jsx("code", { className: "rounded-md bg-slate-100 px-2 py-0.5 text-slate-700", children: company.tin }) }), _jsx("td", { className: "px-4 py-3 text-center tabular-nums text-slate-700", children: company.branchCount }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(Badge, { tone: company.vatRegistered ? 'green' : 'slate', children: company.vatRegistered ? en.common.yes : en.common.no }) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx("button", { type: "button", "aria-label": en.org.open(company.legalName), title: en.org.open(company.legalName), onClick: (event) => {
                                                            event.stopPropagation();
                                                            navigate(`/settings/companies/${company.id}`);
                                                        }, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600", children: _jsx(ChevronRight, { className: "h-4 w-4" }) }) })] }, company.id))) })] }) }))] }), _jsx(CompanyFormDialog, { open: creating, company: null, onClose: () => setCreating(false), onSaved: (company) => {
                        setCreating(false);
                        toast.success(en.org.created(company.tradeName));
                        navigate(`/settings/companies/${company.id}`);
                    } })] }) }));
}
//# sourceMappingURL=CompaniesPage.js.map