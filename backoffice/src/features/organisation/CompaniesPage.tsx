import { BadgePercent, Building2, ChevronRight, Coins, GitBranch, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError, PERMISSIONS, type CompanyDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { RowMenu } from '../../components/ui/RowMenu.js';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatCard,
} from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useCompanies, useDeleteCompany } from './api.js';
import { CompanyFormDialog } from './CompanyFormDialog.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';

export function CompaniesPage() {
  const toast = useToast();
  const companies = useCompanies();
  const navigate = useNavigate();
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const confirm = useConfirm();
  const remove = useDeleteCompany();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CompanyDto | null>(null);

  const onDelete = async (company: CompanyDto) => {
    const t = en.org.deleteConfirm;
    if (!(await confirm({ title: t.title, message: t.message(company.tradeName), confirmLabel: t.confirm }))) return;
    try {
      await remove.mutateAsync(company.id);
      toast.success(en.org.deleted(company.tradeName));
    } catch (caught) {
      toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  };

  const list = companies.data ?? [];
  const branchTotal = list.reduce((sum, company) => sum + company.branchCount, 0);
  const vatCount = list.filter((company) => company.vatRegistered).length;
  const currencies = [...new Set(list.map((company) => company.currency))].join(', ');

  return (
    <Can
      permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<Building2 className="h-8 w-8" />}
          title={en.org.title}
          description={en.org.intro}
          actions={
            canManage && (
              <Button
                size="lg"
                icon={<Plus className="h-5 w-5" />}
                onClick={() => setCreating(true)}
              >
                {en.org.newCompany}
              </Button>
            )
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            tone="blue"
            icon={<Building2 className="h-6 w-6" />}
            value={companies.data ? list.length : '—'}
            label={en.org.stats.companies}
          />
          <StatCard
            tone="green"
            icon={<GitBranch className="h-6 w-6" />}
            value={companies.data ? branchTotal : '—'}
            label={en.org.stats.branches}
          />
          <StatCard
            tone="violet"
            icon={<BadgePercent className="h-6 w-6" />}
            value={companies.data ? vatCount : '—'}
            label={en.org.stats.vat}
          />
          <StatCard
            tone="amber"
            icon={<Coins className="h-6 w-6" />}
            value={currencies || '—'}
            label={en.org.stats.currency}
          />
        </div>

        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <Card className="overflow-hidden p-2">
          {companies.isLoading && <LoadingState />}
          {companies.isError && (
            <div className="p-2">
              <ErrorState onRetry={() => void companies.refetch()} />
            </div>
          )}
          {companies.data && list.length === 0 && <EmptyState message={en.org.empty} />}
          {list.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="rounded-l-lg px-4 py-3">{en.org.columns.company}</th>
                    <th className="px-4 py-3">{en.org.columns.tin}</th>
                    <th className="px-4 py-3 text-center">{en.org.columns.branches}</th>
                    <th className="px-4 py-3 text-center">{en.org.columns.vat}</th>
                    <th className="rounded-r-lg px-4 py-3 text-center">{en.org.columns.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((company) => (
                    <tr
                      key={company.id}
                      onClick={() => navigate(`/settings/companies/${company.id}`)}
                      className="cursor-pointer border-b border-slate-100 transition last:border-0 hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{company.legalName}</p>
                        <p className="text-xs text-slate-500">{company.tradeName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <code className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                          {company.tin ?? en.org.noTin}
                        </code>
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                        {company.branchCount}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge tone={company.vatRegistered ? 'green' : 'slate'}>
                          {company.vatRegistered ? en.common.yes : en.common.no}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center" onClick={(event) => event.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={en.org.open(company.legalName)}
                          title={en.org.open(company.legalName)}
                          onClick={(event) => {
                            event.stopPropagation();
                            navigate(`/settings/companies/${company.id}`);
                          }}
                          className="inline-flex h-control-sm w-control-sm items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                        {canManage && (
                          <RowMenu
                            label={en.org.columns.actions}
                            items={[
                              { label: en.common.edit, icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing(company) },
                              { label: en.org.deleteAction, icon: <Trash2 className="h-4 w-4" />, danger: true, separated: true, onSelect: () => void onDelete(company) },
                            ]}
                          />
                        )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <CompanyFormDialog
          open={editing !== null}
          company={editing}
          onClose={() => setEditing(null)}
          onSaved={(company) => {
            setEditing(null);
            toast.success(en.org.saved);
            void company;
          }}
        />
        <CompanyFormDialog
          open={creating}
          company={null}
          onClose={() => setCreating(false)}
          onSaved={(company) => {
            setCreating(false);
            toast.success(en.org.created(company.tradeName));
            navigate(`/settings/companies/${company.id}`);
          }}
        />
      </div>
    </Can>
  );
}
