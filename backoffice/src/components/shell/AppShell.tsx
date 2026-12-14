import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.js';
import { Topbar } from './Topbar.js';
import { ShellOfflineBanner } from './ShellOfflineBanner.js';

const COLLAPSE_KEY = 'cmsr.sidebarCollapsed';

/** The one layout every back-office page renders inside: sidebar + top bar + page. */
export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  const flush = pathname === '/sales/pos' || pathname === '/sales/training' || pathname === '/sales/proforma-pos';

  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);
  useEffect(() => setMobileOpen(false), [pathname]);

  const toggleMenu = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) setCollapsed((value) => !value);
    else setMobileOpen((value) => !value);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      {/* Desktop sidebar */}
      <div className="hidden h-full shrink-0 lg:block">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      </div>

      {/* Mobile drawer */}
      <div
        className={clsx(
          'fixed inset-0 z-40 lg:hidden',
          mobileOpen ? 'pointer-events-auto' : 'pointer-events-none',
        )}
      >
        <div
          className={clsx(
            'absolute inset-0 bg-slate-950/50 transition-opacity',
            mobileOpen ? 'opacity-100' : 'opacity-0',
          )}
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
        <div
          className={clsx(
            'absolute inset-y-0 left-0 transition-transform',
            mobileOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <Sidebar collapsed={false} onToggle={() => setMobileOpen(false)} />
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Topbar onMenu={toggleMenu} />
        <ShellOfflineBanner />
        {/* relative: absolutely positioned descendants (e.g. sr-only labels) stay inside the scroll area */}
        {flush ? (
          // The POS (CMSR-49) fills the content area edge to edge and scrolls inside its own panels.
          <main className="relative min-h-0 flex-1 overflow-hidden">
            <Outlet />
          </main>
        ) : (
          <main className="relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1680px] space-y-5 p-4 sm:p-5 lg:p-6">
              <Outlet />
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
