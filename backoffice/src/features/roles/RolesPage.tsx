import clsx from 'clsx';
import { ArrowDownUp, GitBranch, KeyRound, Pencil, Plus, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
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
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { usePermissions, useRoles } from './api.js';
import { RoleEditor } from './RoleEditor.js';
import { roleLook } from './roleIcons.js';
import { useToast } from '../../components/ui/feedback.js';

type Selection = { mode: 'none' } | { mode: 'new' } | { mode: 'edit'; id: string };

export function RolesPage() {
  const roles = useRoles();
  const permissions = usePermissions();
  const { user } = useAuth();
  const [selection, setSelection] = useState<Selection>({ mode: 'none' });
  const toast = useToast();
  const [sortDesc, setSortDesc] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const sorted = useMemo(() => {
    const list = [...(roles.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    return sortDesc ? list.reverse() : list;
  }, [roles.data, sortDesc]);
  const selectedRole =
    selection.mode === 'edit'
      ? (roles.data?.find((role) => role.id === selection.id) ?? null)
      : null;
  const usersWithRole = roles.data?.reduce((sum, role) => sum + role.userCount, 0) ?? 0;

  useEffect(() => {
    if (selection.mode !== 'none')
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selection]);

  const select = (next: Selection) => {
    setSelection(next);
  };

  return (
    <Can
      permission={PERMISSIONS.SETTINGS_MANAGE}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<ShieldCheck className="h-8 w-8" />}
          title={en.roles.title}
          description={en.roles.intro}
          actions={
            <Button
              size="lg"
              icon={<Plus className="h-5 w-5" />}
              onClick={() => select({ mode: 'new' })}
            >
              {en.roles.newRole}
            </Button>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            tone="blue"
            icon={<Users className="h-6 w-6" />}
            value={roles.data?.length ?? '—'}
            label={en.roles.stats.roles}
          />
          <StatCard
            tone="green"
            icon={<Users className="h-6 w-6" />}
            value={roles.data ? usersWithRole : '—'}
            label={en.roles.stats.users}
          />
          <StatCard
            tone="violet"
            icon={<KeyRound className="h-6 w-6" />}
            value={permissions.data?.length ?? '—'}
            label={en.roles.stats.permissions}
          />
          <StatCard
            tone="blue"
            icon={<GitBranch className="h-6 w-6" />}
            value={user?.branchIds.length ?? 0}
            label={en.roles.stats.branches}
          />
        </div>

        <Card className="overflow-hidden p-2">
          {(roles.isLoading || permissions.isLoading) && <LoadingState />}
          {(roles.isError || permissions.isError) && (
            <div className="p-2">
              <ErrorState
                onRetry={() => void Promise.all([roles.refetch(), permissions.refetch()])}
              />
            </div>
          )}
          {roles.data && roles.data.length === 0 && <EmptyState message={en.roles.empty} />}
          {sorted.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                    <th className="rounded-l-lg px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSortDesc((value) => !value)}
                        className="inline-flex items-center gap-1.5"
                        aria-label={en.roles.sortBy}
                      >
                        {en.roles.columns.name}{' '}
                        <ArrowDownUp className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                      </button>
                    </th>
                    <th className="px-4 py-3">{en.roles.columns.description}</th>
                    <th className="px-4 py-3 text-center">{en.roles.columns.users}</th>
                    <th className="px-4 py-3 text-center">{en.roles.columns.permissions}</th>
                    <th className="rounded-r-lg px-4 py-3 text-center">
                      {en.roles.columns.actions}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((role) => {
                    const active = selection.mode === 'edit' && selection.id === role.id;
                    const look = roleLook(role.name);
                    const Icon = look.icon;
                    return (
                      <tr
                        key={role.id}
                        onClick={() => select({ mode: 'edit', id: role.id })}
                        className={clsx(
                          'cursor-pointer border-b border-slate-100 last:border-0 transition',
                          active ? 'bg-brand-50/70' : 'hover:bg-slate-50',
                        )}
                      >
                        <td className={clsx('px-4 py-3', active && 'rounded-l-lg')}>
                          <span className="flex items-center gap-3">
                            <Icon className={clsx('h-5 w-5', look.className)} aria-hidden />
                            <span className="font-semibold text-slate-900">{role.name}</span>
                            {role.isSystem && <Badge>{en.roles.system}</Badge>}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{role.description}</td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                          {role.userCount}
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                          {role.permissions.length}
                        </td>
                        <td className={clsx('px-4 py-3 text-center', active && 'rounded-r-lg')}>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              select({ mode: 'edit', id: role.id });
                            }}
                            aria-label={en.roles.editRole(role.name)}
                            title={en.roles.editRole(role.name)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div ref={editorRef} className="scroll-mt-24">
          {selection.mode === 'none' && sorted.length > 0 && (
            <p className="text-center text-sm text-slate-500">{en.roles.selectPrompt}</p>
          )}
          {permissions.data && (selection.mode === 'new' || selectedRole) && (
            <RoleEditor
              key={selectedRole?.id ?? 'new'}
              role={selectedRole}
              permissions={permissions.data}
              onCancel={() => setSelection({ mode: 'none' })}
              onSaved={(saved) => {
                toast.success(en.roles.saved);
                setSelection({ mode: 'edit', id: saved.id });
              }}
            />
          )}
        </div>
      </div>
    </Can>
  );
}
