import { BookOpen, ChevronDown, CircleHelp, Info, Keyboard, LogOut, Menu, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../features/auth/useAuth.js';
import { useHealth } from '../../features/status/useHealth.js';
import { en } from '../../i18n/en.js';
import { Button, IconButton } from '../ui/Button.js';
import { Dialog, Popover } from '../ui/Popover.js';
import { CommandPalette } from './CommandPalette.js';
import { Logo } from './Logo.js';
import { NoticesBell } from './NoticesBell.js';
import { VsdcStatusPill } from './VsdcStatusPill.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

function initials(name: string): string {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const health = useHealth();
  const rows: [string, string][] = [
    [en.about.cisName, health.data?.name ?? en.app.name],
    [en.about.cisVersion, health.data?.version ?? '—'],
    [en.about.build, health.data?.build ?? '—'],
    [en.about.support, health.data?.support || en.about.notSet],
    [
      en.about.api,
      health.isError ? en.dashboard.unavailable : (health.data?.status ?? en.dashboard.checking),
    ],
    [en.about.database, health.data?.db ?? '—'],
  ];
  return (
    <Dialog open={open} onClose={onClose} title={en.about.title}>
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <Logo tone="dark" />
        </div>
        <p className="text-sm text-slate-600">{en.about.note}</p>
        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between px-4 py-2.5 text-sm">
              <dt className="text-slate-500">{label}</dt>
              <dd className="font-medium text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Dialog>
  );
}

/** Top bar shared by every page. */
export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const displayName = user?.fullName || user?.username || '';

  return (
    <header className="sticky top-0 z-30 flex h-topbar items-center gap-2 border-b border-line bg-white px-4 sm:px-5">
      <IconButton label={en.nav.openMenu} onClick={onMenu}>
        <Menu className="h-5 w-5" />
      </IconButton>
      <span className="text-lg font-semibold text-ink">{en.app.backOffice}</span>

      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="hidden h-control w-72 items-center gap-2 rounded-control border border-line-input bg-white px-3 text-sm text-ink-muted transition-colors hover:border-line-hover md:flex"
        >
          <Search className="h-4 w-4" aria-hidden />
          <span className="flex-1 text-left">{en.topbar.search}</span>
          <kbd className="rounded bg-slate-100 px-1.5 text-2xs font-medium text-slate-500">
            {isMac ? '⌘ K' : 'Ctrl K'}
          </kbd>
        </button>
        <VsdcStatusPill />
        <IconButton
          label={en.topbar.search}
          className="md:hidden"
          onClick={() => setSearchOpen(true)}
        >
          <Search className="h-4 w-4" />
        </IconButton>

        <NoticesBell />

        <Popover
          className="w-64 p-1.5"
          trigger={({ toggle }) => (
            <IconButton label={en.topbar.help} onClick={toggle}>
              <CircleHelp className="h-4 w-4" />
            </IconButton>
          )}
        >
          {(close) => (
            <div className="text-sm">
              <a
                href="/manual/ERP-CMSR-user-manual.pdf"
                target="_blank"
                rel="noreferrer"
                onClick={close}
                className="flex w-full items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-slate-700 hover:bg-slate-100"
              >
                <BookOpen className="h-4 w-4 text-slate-400" aria-hidden /> {en.topbar.manual}
              </a>
              <button
                type="button"
                onClick={() => {
                  close();
                  setAboutOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-slate-700 hover:bg-slate-100"
              >
                <Info className="h-4 w-4 text-slate-400" aria-hidden /> {en.topbar.about}
              </button>
              <div className="flex items-center gap-2.5 px-3 py-2 text-slate-500">
                <Keyboard className="h-4 w-4 text-slate-400" aria-hidden />
                <span className="flex-1">{en.topbar.shortcutSearch}</span>
                <kbd className="rounded bg-slate-100 px-1.5 text-xs">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
              </div>
            </div>
          )}
        </Popover>

        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />

        <Popover
          className="w-60 p-1.5"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-label={en.topbar.userMenu}
              className="flex items-center gap-2 rounded-control py-1 pl-1 pr-2 transition-colors hover:bg-slate-100"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
                {initials(displayName)}
              </span>
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-sm font-medium capitalize text-ink">
                  {displayName}
                </span>
                <span className="block text-xs text-ink-muted">{user?.roleName ?? '—'}</span>
              </span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" aria-hidden />
            </button>
          )}
        >
          {(close) => (
            <div className="text-sm">
              <div className="px-3 py-2">
                <p className="font-semibold capitalize text-slate-900">{displayName}</p>
                <p className="text-xs text-slate-500">{user?.roleName ?? '—'}</p>
              </div>
              <div className="my-1 h-px bg-slate-100" />
              <button
                type="button"
                onClick={() => {
                  close();
                  setConfirmSignOut(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-red-600 hover:bg-red-50"
              >
                <LogOut className="h-4 w-4" aria-hidden /> {en.common.signOut}
              </button>
            </div>
          )}
        </Popover>
      </div>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <Dialog
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title={en.signOutConfirm.title}
        className="max-w-md"
      >
        <div className="space-y-4 p-5 pt-3">
          <p className="text-sm text-slate-600">{en.signOutConfirm.text}</p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirmSignOut(false)} autoFocus>
              {en.common.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={signingOut}
              icon={<LogOut className="h-4 w-4" aria-hidden />}
              onClick={() => {
                setSigningOut(true);
                void logout().finally(() => setSigningOut(false));
              }}
            >
              {signingOut ? en.signOutConfirm.running : en.common.signOut}
            </Button>
          </div>
        </div>
      </Dialog>
    </header>
  );
}
