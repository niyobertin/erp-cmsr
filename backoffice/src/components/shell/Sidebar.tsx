import clsx from 'clsx';
import { Building2, Check, ChevronDown, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';
import { en } from '../../i18n/en.js';
import { Popover } from '../ui/Popover.js';
import { Logo } from './Logo.js';
import { OutboxBadge } from './OutboxBadge.js';
import { NoticesNavBadge } from './NoticesNavBadge.js';
import { NAVIGATION, visibleNavigation, type NavItem } from './navigation.js';

function containsPath(item: NavItem, pathname: string): boolean {
  if (item.to && (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to))) return true;
  return item.children?.some((child) => containsPath(child, pathname)) ?? false;
}

function SoonTag() {
  return (
    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">
      {en.nav.soon}
    </span>
  );
}

const rowBase =
  'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition';

function NavRow({
  item,
  collapsed,
  nested = false,
}: {
  item: NavItem;
  collapsed: boolean;
  nested?: boolean;
}) {
  const Icon = item.icon;
  const icon = (
    <Icon className={clsx('shrink-0', nested ? 'h-[18px] w-[18px]' : 'h-5 w-5')} aria-hidden />
  );

  if (item.soon || !item.to) {
    return (
      <span
        className={clsx(
          rowBase,
          'cursor-default text-slate-400',
          collapsed && 'justify-center px-0',
        )}
        title={collapsed ? `${item.label} · ${en.nav.soon}` : undefined}
        aria-disabled="true"
      >
        {icon}
        {!collapsed && (
          <>
            <span className="flex-1 truncate text-left">{item.label}</span>
            <SoonTag />
          </>
        )}
      </span>
    );
  }

  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        clsx(
          rowBase,
          collapsed && 'justify-center px-0',
          isActive
            ? 'bg-gradient-to-r from-brand-600 to-brand-500 text-white shadow-lg shadow-brand-900/40'
            : 'text-slate-300 hover:bg-white/5 hover:text-white',
        )
      }
    >
      {icon}
      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
      {item.badge === 'outbox' && <OutboxBadge collapsed={collapsed} />}
      {item.badge === 'notices' && <NoticesNavBadge collapsed={collapsed} />}
    </NavLink>
  );
}

function NavGroup({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { pathname } = useLocation();
  const active = containsPath(item, pathname);
  const [open, setOpen] = useState(active);
  useEffect(() => {
    if (active) setOpen(true);
  }, [active]);
  const Icon = item.icon;

  if (collapsed) {
    // Collapsed rail: show the children's icons directly.
    return (
      <>
        {item.children?.map((child) => (
          <NavRow key={child.label} item={child} collapsed />
        ))}
      </>
    );
  }

  return (
    <div className={clsx('rounded-xl', open && active && 'bg-white/[0.04]')}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={clsx(
          rowBase,
          active ? 'text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
        )}
      >
        <Icon className="h-5 w-5 shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left">{item.label}</span>
        <ChevronDown
          className={clsx('h-4 w-4 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <div className="relative ml-[22px] space-y-1 border-l border-white/10 py-1 pl-3 pr-1">
          {item.children?.map((child) => (
            <NavRow key={child.label} item={child} collapsed={false} nested />
          ))}
        </div>
      )}
    </div>
  );
}

function BranchCard({ collapsed }: { collapsed: boolean }) {
  const { user, activeBranchId, setActiveBranchId } = useAuth();
  const branches = user?.branchIds ?? [];
  const names = new Map((user?.branches ?? []).map((branch) => [branch.id, branch]));
  const label = (id: string) => {
    const branch = names.get(id);
    return branch?.name
      ? `${branch.name}${branch.bhfId ? ` · ${branch.bhfId}` : ''}`
      : en.branch.name(id);
  };
  const current = activeBranchId ? label(activeBranchId) : en.branch.none;

  const face = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-slate-200">
        <Building2 className="h-5 w-5" aria-hidden />
      </span>
      {!collapsed && (
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-semibold text-white">{current}</span>
          <span className="block truncate text-xs text-slate-400">
            {en.branch.count(branches.length)}
          </span>
        </span>
      )}
    </>
  );

  if (branches.length <= 1) {
    return (
      <div
        className={clsx(
          'flex items-center gap-3 rounded-xl border border-white/10 bg-navy-900/80 p-3',
          collapsed && 'justify-center p-2',
        )}
      >
        {face}
      </div>
    );
  }

  return (
    <Popover
      align="left"
      className="bottom-full mb-2 w-64 p-1.5"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={en.branch.switch}
          className={clsx(
            'flex w-full items-center gap-3 rounded-xl border border-white/10 bg-navy-900/80 p-3 transition hover:border-white/20',
            collapsed && 'justify-center p-2',
          )}
        >
          {face}
          {!collapsed && <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />}
        </button>
      )}
    >
      {(close) => (
        <div role="listbox" aria-label={en.branch.switch}>
          <p className="px-2.5 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {en.branch.switch}
          </p>
          {branches.map((id) => (
            <button
              key={id}
              type="button"
              role="option"
              aria-selected={id === activeBranchId}
              onClick={() => {
                setActiveBranchId(id);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
            >
              <Building2 className="h-4 w-4 text-slate-400" aria-hidden />
              <span className="flex-1 truncate">{label(id)}</span>
              {id === activeBranchId && <Check className="h-4 w-4 text-brand-600" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

/** Dark sidebar shared by every page. */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { user } = useAuth();
  const items = useMemo(
    () => visibleNavigation(NAVIGATION, new Set(user?.permissions ?? [])),
    [user?.permissions],
  );

  return (
    <aside
      className={clsx(
        'relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-navy-800 via-navy-900 to-navy-950 text-white transition-[width] duration-200',
        collapsed ? 'w-[84px]' : 'w-[284px]',
      )}
    >
      <div
        className={clsx(
          'flex h-[72px] shrink-0 items-center',
          collapsed ? 'justify-center' : 'justify-between px-6',
        )}
      >
        <Logo showName={!collapsed} />
        {!collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={en.nav.collapse}
            className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:block"
          >
            <ChevronsLeft className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav
        aria-label={en.nav.main}
        className={clsx(
          'relative z-10 flex-1 space-y-1 overflow-y-auto py-4',
          collapsed ? 'px-3' : 'px-4',
        )}
      >
        {items.map((item) =>
          item.children ? (
            <NavGroup key={item.label} item={item} collapsed={collapsed} />
          ) : (
            <NavRow key={item.label} item={item} collapsed={collapsed} />
          ),
        )}
        {collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={en.nav.expand}
            className="mt-4 flex w-full justify-center rounded-xl py-2.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <ChevronsRight className="h-5 w-5" />
          </button>
        )}
      </nav>

      {/* Decorative waves */}
      <svg
        className="pointer-events-none absolute bottom-0 left-0 w-full text-brand-500"
        viewBox="0 0 284 180"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path d="M0 70c40-30 80-34 120-10s90 30 164-24v144H0Z" fill="currentColor" opacity=".10" />
        <path d="M0 110c50-26 96-22 140 0s92 18 144-14v84H0Z" fill="currentColor" opacity=".10" />
      </svg>

      <div className={clsx('relative z-10 shrink-0 pb-5 pt-3', collapsed ? 'px-3' : 'px-4')}>
        <BranchCard collapsed={collapsed} />
      </div>
    </aside>
  );
}
