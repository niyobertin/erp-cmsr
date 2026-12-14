import clsx from 'clsx';
import { Building2, Check, ChevronDown, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';
import { en } from '../../i18n/en.js';
import { Popover } from '../ui/Popover.js';
import { Logo } from './Logo.js';
import { OutboxBadge } from './OutboxBadge.js';
import { NoticesNavBadge } from './NoticesNavBadge.js';
import type { NavItem } from './navigation.js';
import { useVisibleNavigation } from './useNavigation.js';

function containsPath(item: NavItem, pathname: string): boolean {
  if (item.to && (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to))) return true;
  return item.children?.some((child) => containsPath(child, pathname)) ?? false;
}

function SoonTag() {
  return (
    <span className="rounded bg-white/10 px-1.5 text-2xs font-medium text-slate-300">
      {en.nav.soon}
    </span>
  );
}

const rowBase =
  'group relative flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-sm font-medium transition-colors duration-150';

function NavRow({
  item,
  collapsed,
}: {
  item: NavItem;
  collapsed: boolean;
  /** Kept for callers; nested rows look the same since the compact refinement. */
  nested?: boolean;
}) {
  const Icon = item.icon;
  const icon = (
    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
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
            ? 'bg-white/[0.12] text-white'
            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white',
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
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={clsx(
          rowBase,
          active ? 'text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
        )}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left">{item.label}</span>
        <ChevronDown
          className={clsx('h-3.5 w-3.5 text-slate-400 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <div className="relative ml-[19px] space-y-0.5 border-l border-white/10 py-0.5 pl-2.5">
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
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-white/10 text-slate-200">
        <Building2 className="h-4 w-4" aria-hidden />
      </span>
      {!collapsed && (
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-medium text-white">{current}</span>
          <span className="block truncate text-2xs text-slate-400">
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
          'flex items-center gap-2.5 rounded-control bg-white/[0.06] p-2',
          collapsed && 'justify-center p-1.5',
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
            'flex w-full items-center gap-2.5 rounded-control bg-white/[0.06] p-2 transition-colors hover:bg-white/10',
            collapsed && 'justify-center p-1.5',
          )}
        >
          {face}
          {!collapsed && <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />}
        </button>
      )}
    >
      {(close) => (
        <div role="listbox" aria-label={en.branch.switch}>
          <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-ink-muted">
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
              className="flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100"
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
  const items = useVisibleNavigation();

  return (
    <aside
      className={clsx(
        'relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-navy-800 via-navy-900 to-navy-950 text-white transition-[width] duration-200',
        collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
      )}
    >
      <div
        className={clsx(
          'flex h-topbar shrink-0 items-center',
          collapsed ? 'justify-center' : 'justify-between px-4',
        )}
      >
        <Logo showName={!collapsed} />
        {!collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={en.nav.collapse}
            className="hidden rounded-control p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:block"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav
        aria-label={en.nav.main}
        className={clsx(
          'relative z-10 flex-1 space-y-0.5 overflow-y-auto py-2',
          collapsed ? 'px-2' : 'px-3',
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
            className="mt-3 flex h-9 w-full items-center justify-center rounded-control text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        )}
      </nav>

      <div className={clsx('relative z-10 shrink-0 pb-3 pt-2', collapsed ? 'px-2' : 'px-3')}>
        <BranchCard collapsed={collapsed} />
      </div>
    </aside>
  );
}
