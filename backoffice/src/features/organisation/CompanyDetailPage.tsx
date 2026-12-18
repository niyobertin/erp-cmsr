import clsx from 'clsx';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Cpu,
  GitBranch,
  History,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError, PERMISSIONS, type BranchDto, type DeviceDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatCard,
} from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useBranchDevices, useBranches, useCompany } from './api.js';
import { BranchFormDialog } from './BranchFormDialog.js';
import { CompanyFormDialog } from './CompanyFormDialog.js';
import { DeviceFormDialog } from './DeviceFormDialog.js';
import { useToast } from '../../components/ui/feedback.js';
import { useCompanySync, useCompanySyncStates } from '../notices/api.js';

type Editing =
  | { kind: 'none' }
  | { kind: 'company' }
  | { kind: 'branch'; branch: BranchDto | null }
  | { kind: 'device'; device?: DeviceDto };

/** Why a branch is flagged against RRA (CMSR-27). */
function mismatchReason(branch: BranchDto): string {
  if (!branch.rraSyncedAt) return en.branches.rra.unknownTitle;
  if (branch.active && branch.rraStatusCode && branch.rraStatusCode !== '01')
    return en.branches.rra.closedTitle(branch.rraStatusCode);
  return en.branches.rra.hqTitle;
}

function RraBadge({ branch }: { branch: BranchDto }) {
  if (branch.rraMismatch)
    return (
      <span title={mismatchReason(branch)}>
        <Badge tone="amber">
          <TriangleAlert className="mr-1 inline h-3 w-3" aria-hidden />
          {en.branches.rra.mismatch}
        </Badge>
        <span className="sr-only">{mismatchReason(branch)}</span>
      </span>
    );
  if (!branch.rraSyncedAt) return <Badge tone="slate">{en.branches.rra.notSynced}</Badge>;
  return (
    <span title={en.branches.rra.lastSync(new Date(branch.rraSyncedAt).toLocaleString())}>
      <Badge tone="green">{en.branches.rra.inSync}</Badge>
    </span>
  );
}

/** "Sync with RRA" plus the last branch-list sync time (CMSR-27). */
function BranchSyncStatus({ canManage }: { canManage: boolean }) {
  const states = useCompanySyncStates();
  const sync = useCompanySync();
  const toast = useToast();
  const state = states.data?.find((row) => row.kind === 'branches');
  const failed = state?.lastResultCd && !['000', '001'].includes(state.lastResultCd);
  const status = failed
    ? en.branches.rra.failed(state!.lastResultCd!)
    : state?.lastSyncAt
      ? en.branches.rra.lastSync(new Date(state.lastSyncAt).toLocaleString())
      : en.branches.rra.never;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={clsx('text-xs', failed ? 'text-amber-700' : 'text-slate-500')}
        title={en.branches.rra.schedule}
      >
        {states.data ? status : ''}
      </span>
      {canManage && (
        <Button
          size="sm"
          variant="secondary"
          disabled={sync.isPending}
          icon={<RefreshCw className={clsx('h-4 w-4', sync.isPending && 'animate-spin')} />}
          onClick={async () => {
            try {
              const result = await sync.mutateAsync('branches');
              toast.success(
                result.resultCd === '001'
                  ? en.branches.rra.noNews
                  : en.branches.rra.synced(result.created, result.mismatches ?? 0),
              );
            } catch (caught) {
              toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
            }
          }}
        >
          {sync.isPending ? en.branches.rra.syncing : en.branches.rra.syncNow}
        </Button>
      )}
    </div>
  );
}

const place = (branch: BranchDto) =>
  [branch.district, branch.sector, branch.location].filter(Boolean).join(', ') || '—';

/** One company: its details, its branches, and the devices of the selected branch. */
export function CompanyDetailPage() {
  const companyId = useParams().companyId ?? '';
  const company = useCompany(companyId);
  const branches = useBranches(companyId);
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>({ kind: 'none' });
  const toast = useToast();

  // Select the first branch once branches load.
  useEffect(() => {
    if (!selectedId && branches.data?.[0]) setSelectedId(branches.data[0].id);
  }, [branches.data, selectedId]);

  const selected = branches.data?.find((branch) => branch.id === selectedId) ?? null;
  const deviceTotal = branches.data?.reduce((sum, branch) => sum + branch.deviceCount, 0) ?? 0;
  const mismatchCount = branches.data?.filter((branch) => branch.rraMismatch).length ?? 0;
  const close = () => setEditing({ kind: 'none' });

  if (company.isLoading) return <LoadingState />;
  if (company.isError || !company.data) {
    return (
      <ErrorState
        message={company.error?.message ?? en.common.error}
        onRetry={() => void company.refetch()}
      />
    );
  }
  const c = company.data;

  return (
    <Can
      permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <Link
          to="/settings/companies"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> {en.org.title}
        </Link>

        <PageHeader
          icon={<Building2 className="h-8 w-8" />}
          title={c.legalName}
          description={`${c.tradeName} · TIN ${c.tin}`}
          actions={
            canManage && (
              <Button
                variant="secondary"
                icon={<Pencil className="h-4 w-4" />}
                onClick={() => setEditing({ kind: 'company' })}
              >
                {en.org.editCompany}
              </Button>
            )
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            tone="blue"
            icon={<GitBranch className="h-6 w-6" />}
            value={branches.data?.length ?? '—'}
            label={en.org.stats.branches}
          />
          <StatCard
            tone="violet"
            icon={<Cpu className="h-6 w-6" />}
            value={branches.data ? deviceTotal : '—'}
            label={en.devices.title}
          />
          <StatCard
            tone={c.vatRegistered ? 'green' : 'slate'}
            icon={<CheckCircle2 className="h-6 w-6" />}
            value={c.vatRegistered ? en.common.yes : en.common.no}
            label={en.org.stats.vat}
          />
        </div>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">{en.org.company}</h2>
            <Can permission={PERMISSIONS.AUDIT_VIEW}>
              <Link
                to={`/audit-logs?entity=Company&entityId=${c.id}`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
              >
                <History className="h-4 w-4" aria-hidden /> {en.roles.auditTrail}
              </Link>
            </Can>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={en.org.fields.tin} value={c.tin} mono />
            <Detail label={en.org.fields.legalName} value={c.legalName} />
            <Detail label={en.org.fields.tradeName} value={c.tradeName} />
            <Detail label={en.org.fields.currency} value={c.currency} />
            <Detail label={en.org.fields.addressLine(1)} value={c.addressLine1} />
            <Detail label={en.org.fields.addressLine(2)} value={c.addressLine2} />
            <Detail label={en.org.fields.addressLine(3)} value={c.addressLine3} />
            <Detail label={en.org.fields.phone} value={c.phone} />
          </dl>
        </Card>

        <div className="grid gap-6 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">{en.branches.title}</h2>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <BranchSyncStatus canManage={canManage} />
                {canManage && (
                  <Button
                    size="sm"
                    icon={<Plus className="h-4 w-4" />}
                    onClick={() => setEditing({ kind: 'branch', branch: null })}
                  >
                    {en.branches.newBranch}
                  </Button>
                )}
              </div>
            </div>
            {mismatchCount > 0 && (
              <div
                role="alert"
                className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
              >
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {en.branches.rra.mismatchWarning(mismatchCount)}
              </div>
            )}
            <div className="p-2">
              {branches.isLoading && <LoadingState />}
              {branches.isError && <ErrorState onRetry={() => void branches.refetch()} />}
              {branches.data?.length === 0 && <EmptyState message={en.branches.empty} />}
              {branches.data && branches.data.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        <th className="rounded-l-lg px-4 py-3">{en.branches.columns.branch}</th>
                        <th className="px-4 py-3">{en.branches.columns.location}</th>
                        <th className="px-4 py-3 text-center">{en.branches.columns.devices}</th>
                        <th className="px-4 py-3 text-center">{en.branches.columns.status}</th>
                        <th className="px-4 py-3 text-center">{en.branches.columns.rra}</th>
                        <th className="rounded-r-lg px-4 py-3 text-center">
                          {en.branches.columns.actions}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {branches.data.map((branch) => {
                        const active = branch.id === selectedId;
                        return (
                          <tr
                            key={branch.id}
                            onClick={() => setSelectedId(branch.id)}
                            aria-selected={active}
                            className={clsx(
                              'cursor-pointer border-b border-slate-100 transition last:border-0',
                              active ? 'bg-brand-50/70' : 'hover:bg-slate-50',
                            )}
                          >
                            <td className={clsx('px-4 py-3', active && 'rounded-l-lg')}>
                              <span className="flex items-center gap-2.5">
                                <code className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700">
                                  {branch.bhfId}
                                </code>
                                <span className="font-semibold text-slate-900">{branch.name}</span>
                                {branch.isHq && <Badge>{en.branches.hq}</Badge>}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <span className="flex items-center gap-1.5">
                                <MapPin
                                  className="h-3.5 w-3.5 shrink-0 text-slate-400"
                                  aria-hidden
                                />{' '}
                                {place(branch)}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                              {branch.deviceCount}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <Badge tone={branch.active ? 'green' : 'slate'}>
                                {branch.active ? en.common.active : en.common.inactive}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <RraBadge branch={branch} />
                            </td>
                            <td className={clsx('px-4 py-3 text-center', active && 'rounded-r-lg')}>
                              {canManage && (
                                <button
                                  type="button"
                                  aria-label={`${en.branches.editBranch}: ${branch.name}`}
                                  title={en.branches.editBranch}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setEditing({ kind: 'branch', branch });
                                  }}
                                  className="inline-flex h-control-sm w-control-sm items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>

          <DevicesPanel
            branch={selected}
            canManage={canManage}
            onAdd={() => setEditing({ kind: 'device' })}
            onEdit={(device) => setEditing({ kind: 'device', device })}
          />
        </div>

        <CompanyFormDialog
          open={editing.kind === 'company'}
          company={c}
          onClose={close}
          onSaved={() => {
            close();
            toast.success(en.org.saved);
            void company.refetch();
          }}
        />
        <BranchFormDialog
          open={editing.kind === 'branch'}
          companyId={companyId}
          branch={editing.kind === 'branch' ? editing.branch : null}
          firstBranch={branches.data?.length === 0}
          onClose={close}
          onSaved={(branch) => {
            close();
            toast.success(en.branches.saved);
            setSelectedId(branch.id);
          }}
        />
        {selected && (
          <DeviceFormDialog
            open={editing.kind === 'device'}
            branchId={selected.id}
            device={editing.kind === 'device' ? (editing.device ?? null) : null}
            onClose={close}
            onSaved={() => {
              close();
              toast.success(editing.kind === 'device' && editing.device ? en.devices.updated : en.devices.saved);
            }}
          />
        )}
      </div>
    </Can>
  );
}

function DevicesPanel({
  branch,
  canManage,
  onAdd,
  onEdit,
}: {
  branch: BranchDto | null;
  canManage: boolean;
  onAdd: () => void;
  onEdit: (device: DeviceDto) => void;
}) {
  const devices = useBranchDevices(branch?.id ?? null);
  const navigate = useNavigate();

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <h2 className="truncate text-base font-semibold text-slate-900">
          {branch ? en.devices.of(branch.name) : en.devices.title}
        </h2>
        {canManage && branch?.active && (
          <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={onAdd}>
            {en.devices.newDevice}
          </Button>
        )}
      </div>
      <div className="p-3">
        {!branch && <EmptyState message={en.devices.pick} />}
        {branch && devices.isLoading && <LoadingState />}
        {devices.isError && <ErrorState onRetry={() => void devices.refetch()} />}
        {devices.data?.length === 0 && <EmptyState message={en.devices.empty} />}
        <ul className="space-y-2">
          {devices.data?.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3"
            >
              <span
                className={clsx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                  device.initialized
                    ? 'bg-emerald-50 text-emerald-600'
                    : 'bg-amber-50 text-amber-600',
                )}
              >
                <Cpu className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-sm font-semibold text-slate-900">
                  {device.deviceSerial}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {device.sdcId ?? device.vsdcBaseUrl} ·{' '}
                  {en.devices.environments[device.environment]}
                </p>
              </div>
              <Badge tone={device.initialized ? 'green' : 'amber'}>
                {device.initialized ? en.devices.initialized : en.devices.notInitialized}
              </Badge>
              {canManage && (
                <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(device)}>
                  {en.devices.edit}
                </Button>
              )}
              <Button
                size="sm"
                variant={device.initialized || !canManage ? 'ghost' : 'primary'}
                icon={device.initialized || !canManage ? undefined : <Zap className="h-4 w-4" />}
                onClick={() => navigate(`/settings/devices/${device.id}`)}
              >
                {device.initialized || !canManage ? en.devices.details : en.devices.initialize}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
