import clsx from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  Info,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  Hash,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { PERMISSIONS, type UserDto } from '@cmsr/shared';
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
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useUserOptions, useUsers } from './api.js';
import { PinDialog, ResetPasswordDialog } from './CredentialDialogs.js';
import { UserFormDialog } from './UserFormDialog.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';

type Status = '' | 'active' | 'inactive' | 'locked';
type Dialog =
  | { kind: 'none' }
  | { kind: 'form'; user: UserDto | null }
  | { kind: 'password'; user: UserDto }
  | { kind: 'pin'; user: UserDto };

const PAGE_SIZE = 25;

/** Debounces the search box so typing does not fire a request per key. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function initials(user: UserDto) {
  const source = user.fullName ?? user.username;
  return source
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export function UsersPage() {
  const { user: me } = useAuth();
  const canManage = usePermission(PERMISSIONS.USERS_MANAGE);
  const [search, setSearch] = useState('');
  const [roleId, setRoleId] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  // The last opened dialog stays mounted while it animates out; `seq` gives each opening fresh form state.
  const [dialog, setDialogState] = useState<Dialog & { seq?: number }>({ kind: 'none' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const setDialog = (next: Dialog) => {
    setDialogState({ ...next, seq: (dialog.seq ?? 0) + 1 });
    setDialogOpen(true);
  };
  const toast = useToast();
  const debouncedSearch = useDebounced(search);

  useEffect(() => setPage(1), [debouncedSearch, roleId, status]);

  const users = useUsers({
    page,
    pageSize: PAGE_SIZE,
    q: debouncedSearch || undefined,
    roleId: roleId || undefined,
    status: status || undefined,
  });
  const options = useUserOptions();
  // Stat cards count across all users, independent of the table filters.
  const all = useUsers({ pageSize: 1 });
  const active = useUsers({ pageSize: 1, status: 'active' });
  const locked = useUsers({ pageSize: 1, status: 'locked' });
  const inactive = useUsers({ pageSize: 1, status: 'inactive' });

  const close = () => setDialogOpen(false);
  const done = (message: string) => {
    close();
    toast.success(message);
  };
  const total = users.data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <Can
      permission={[PERMISSIONS.USERS_MANAGE, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<Users className="h-8 w-8" />}
          title={en.users.title}
          description={en.users.intro}
          actions={
            canManage && (
              <Button
                size="lg"
                icon={<Plus className="h-5 w-5" />}
                disabled={!options.data}
                onClick={() => setDialog({ kind: 'form', user: null })}
              >
                {en.users.newUser}
              </Button>
            )
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            tone="blue"
            icon={<Users className="h-6 w-6" />}
            value={all.data?.total ?? '—'}
            label={en.users.stats.total}
          />
          <StatCard
            tone="green"
            icon={<UserCheck className="h-6 w-6" />}
            value={active.data?.total ?? '—'}
            label={en.users.stats.active}
          />
          <StatCard
            tone="amber"
            icon={<Lock className="h-6 w-6" />}
            value={locked.data?.total ?? '—'}
            label={en.users.stats.locked}
          />
          <StatCard
            tone="slate"
            icon={<UserX className="h-6 w-6" />}
            value={inactive.data?.total ?? '—'}
            label={en.users.stats.inactive}
          />
        </div>
        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <label className="relative min-w-[220px] flex-1">
              <span className="sr-only">{en.users.search}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                className="field-input pl-9"
                placeholder={en.users.search}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <SearchSelect
              className="w-52"
              aria-label={en.users.columns.role}
              value={roleId}
              onChange={setRoleId}
              options={[
                { value: '', label: en.users.allRoles },
                ...(options.data?.roles.map((role) => ({ value: role.id, label: role.name })) ??
                  []),
              ]}
            />
            <SearchSelect
              className="w-44"
              aria-label={en.users.columns.status}
              value={status}
              onChange={(next) => setStatus(next as Status)}
              options={[
                { value: '', label: en.users.allStatuses },
                ...(['active', 'inactive', 'locked'] as const).map((value) => ({
                  value,
                  label: en.users.statuses[value] ?? value,
                })),
              ]}
            />
          </div>

          <div className="p-2">
            {users.isLoading && <LoadingState />}
            {users.isError && (
              <ErrorState message={users.error.message} onRetry={() => void users.refetch()} />
            )}
            {users.data?.data.length === 0 && <EmptyState message={en.users.empty} />}
            {users.data && users.data.data.length > 0 && (
              <div
                className={clsx(
                  'overflow-x-auto transition-opacity',
                  users.isPlaceholderData && 'opacity-60',
                )}
              >
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{en.users.columns.user}</th>
                      <th className="px-4 py-3">{en.users.columns.role}</th>
                      <th className="px-4 py-3">{en.users.columns.branches}</th>
                      <th className="px-4 py-3">{en.users.columns.status}</th>
                      <th className="px-4 py-3">{en.users.columns.rra}</th>
                      <th className="px-4 py-3">{en.users.columns.lastLogin}</th>
                      <th className="rounded-r-lg px-4 py-3 text-center">
                        {en.users.columns.actions}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.data.data.map((user) => (
                      <tr
                        key={user.id}
                        className={clsx(
                          'border-b border-slate-100 last:border-0',
                          !user.active && 'text-slate-400',
                        )}
                      >
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-3">
                            <span
                              className={clsx(
                                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                                user.active
                                  ? 'bg-brand-50 text-brand-700'
                                  : 'bg-slate-100 text-slate-400',
                              )}
                              aria-hidden
                            >
                              {initials(user)}
                            </span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span
                                  className={clsx(
                                    'truncate font-semibold',
                                    user.active ? 'text-slate-900' : 'text-slate-500',
                                  )}
                                >
                                  {user.fullName ?? user.username}
                                </span>
                                {user.id === me?.id && <Badge>{en.users.you}</Badge>}
                              </span>
                              <span className="block truncate font-mono text-xs text-slate-500">
                                {user.username}
                              </span>
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck className="h-4 w-4 text-slate-400" aria-hidden />
                            {user.roleName ?? (
                              <span className="text-slate-400">{en.users.noRole}</span>
                            )}
                          </span>
                          {user.hasPin && (
                            <span
                              className="ml-2 inline-flex items-center gap-0.5 text-xs text-slate-500"
                              title={en.users.pin}
                            >
                              <Hash className="h-3 w-3" aria-hidden /> {en.users.pin}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex flex-wrap gap-1">
                            {user.branches.map((branch) => (
                              <Badge key={branch.id} tone="slate">
                                {branch.name
                                  ? `${branch.bhfId} · ${branch.name}`
                                  : en.branch.name(branch.id)}
                              </Badge>
                            ))}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {user.lockedUntil ? (
                            <Badge tone="amber">{en.users.statuses.locked}</Badge>
                          ) : (
                            <Badge tone={user.active ? 'green' : 'slate'}>
                              {user.active ? en.users.statuses.active : en.users.statuses.inactive}
                            </Badge>
                          )}
                          {user.mustChangePassword && (
                            <span className="mt-1 block text-xs text-amber-700">
                              {en.users.mustChange}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <RraSyncBadge user={user} />
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {user.lastLoginAt
                            ? new Date(user.lastLoginAt).toLocaleString()
                            : en.users.never}
                        </td>
                        <td className="px-4 py-3">
                          {canManage && (
                            <span className="flex justify-center gap-1.5">
                              <RowAction
                                label={`${en.users.actions.edit}: ${user.username}`}
                                onClick={() => setDialog({ kind: 'form', user })}
                              >
                                <Pencil className="h-4 w-4" />
                              </RowAction>
                              <RowAction
                                label={`${en.users.actions.password}: ${user.username}`}
                                onClick={() => setDialog({ kind: 'password', user })}
                              >
                                <KeyRound className="h-4 w-4" />
                              </RowAction>
                              <RowAction
                                label={`${en.users.actions.pin}: ${user.username}`}
                                onClick={() => setDialog({ kind: 'pin', user })}
                              >
                                <Hash className="h-4 w-4" />
                              </RowAction>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {total > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.users.page(from, to, total)}</span>
              <span className="flex gap-1.5">
                <RowAction
                  label={en.users.previous}
                  disabled={page === 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </RowAction>
                <RowAction
                  label={en.users.next}
                  disabled={to >= total}
                  onClick={() => setPage((value) => value + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </RowAction>
              </span>
            </div>
          )}
        </Card>

        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {en.users.rraNote}
        </p>

        {dialog.kind === 'form' && options.data && (
          <UserFormDialog
            key={dialog.seq}
            open={dialogOpen}
            user={dialog.user}
            options={options.data}
            onClose={close}
            onSaved={(saved, created) =>
              done(
                created
                  ? en.users.created(saved.fullName ?? saved.username)
                  : en.users.saved(saved.fullName ?? saved.username),
              )
            }
          />
        )}
        {dialog.kind === 'password' && (
          <ResetPasswordDialog
            key={dialog.seq}
            open={dialogOpen}
            user={dialog.user}
            onClose={close}
            onDone={done}
          />
        )}
        {dialog.kind === 'pin' && (
          <PinDialog
            key={dialog.seq}
            open={dialogOpen}
            user={dialog.user}
            onClose={close}
            onDone={done}
          />
        )}
      </div>
    </Can>
  );
}

const RRA_TONES = {
  SYNCED: 'green',
  PENDING: 'amber',
  FAILED: 'red',
  NOT_SYNCED: 'slate',
} as const;

function RraSyncBadge({ user }: { user: UserDto }) {
  const hint =
    user.rraSync === 'SYNCED'
      ? en.users.rraSyncHint.SYNCED(
          user.syncedToRraAt ? new Date(user.syncedToRraAt).toLocaleString() : '—',
        )
      : en.users.rraSyncHint[user.rraSync];
  return (
    <span title={hint} className="inline-flex whitespace-nowrap">
      <Badge tone={RRA_TONES[user.rraSync]}>{en.users.rraSync[user.rraSync]}</Badge>
    </span>
  );
}

function RowAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
