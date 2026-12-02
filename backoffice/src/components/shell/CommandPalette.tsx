import clsx from 'clsx';
import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';
import { en } from '../../i18n/en.js';
import { Dialog } from '../ui/Popover.js';
import { NAVIGATION, destinations, visibleNavigation } from './navigation.js';

/** ⌘K / Ctrl+K page jumper over the pages the user can open. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  const pages = useMemo(
    () => destinations(visibleNavigation(NAVIGATION, new Set(user?.permissions ?? []))),
    [user?.permissions],
  );
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? pages.filter((page) => page.path.toLowerCase().includes(q)) : pages;
  }, [pages, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
    }
  }, [open]);
  useEffect(() => setIndex(0), [query]);

  const go = (to: string) => {
    navigate(to);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} className="max-w-xl overflow-hidden">
      <div className="flex items-center gap-3 border-b border-slate-100 px-4">
        <Search className="h-5 w-5 text-slate-400" aria-hidden />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (event.key === 'Enter' && results[index]) {
              go(results[index].to);
            }
          }}
          placeholder={en.topbar.searchHint}
          aria-label={en.topbar.searchHint}
          className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-slate-400"
        />
        <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-500">
          Esc
        </kbd>
      </div>
      <ul className="max-h-80 overflow-y-auto p-2" role="listbox">
        {results.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-slate-500">{en.topbar.noResults}</li>
        )}
        {results.map((page, i) => {
          const Icon = page.icon;
          return (
            <li key={page.to}>
              <button
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseEnter={() => setIndex(i)}
                onClick={() => go(page.to)}
                className={clsx(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm',
                  i === index ? 'bg-brand-50 text-brand-700' : 'text-slate-700',
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span className="flex-1">{page.path}</span>
                {i === index && <CornerDownLeft className="h-4 w-4" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
