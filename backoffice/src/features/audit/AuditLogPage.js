import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { History, Info } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Card, ErrorState, PageHeader } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
/** Placeholder until the audit log viewer (GET /api/v1/audit/logs) exists. */
export function AuditLogPage() {
    const [params] = useSearchParams();
    const entity = params.get('entity');
    const entityId = params.get('entityId');
    return (_jsx(Can, { permission: PERMISSIONS.AUDIT_VIEW, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(History, { className: "h-8 w-8" }), title: en.audit.title, description: en.audit.description }), _jsxs(Card, { className: "space-y-2 p-6", children: [entity && entityId && (_jsx("p", { className: "text-sm text-slate-500", children: en.audit.filter(entity, entityId) })), _jsxs("p", { className: "flex items-start gap-2 text-sm text-slate-700", children: [_jsx(Info, { className: "mt-0.5 h-4 w-4 shrink-0 text-brand-600", "aria-hidden": true }), ' ', en.audit.pending] })] })] }) }));
}
//# sourceMappingURL=AuditLogPage.js.map