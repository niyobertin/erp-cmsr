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
  return (
    <Can
      permission={PERMISSIONS.AUDIT_VIEW}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<History className="h-8 w-8" />}
          title={en.audit.title}
          description={en.audit.description}
        />
        <Card className="space-y-2 p-6">
          {entity && entityId && (
            <p className="text-sm text-slate-500">{en.audit.filter(entity, entityId)}</p>
          )}
          <p className="flex items-start gap-2 text-sm text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden />{' '}
            {en.audit.pending}
          </p>
        </Card>
      </div>
    </Can>
  );
}
