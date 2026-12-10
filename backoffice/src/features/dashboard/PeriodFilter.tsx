import clsx from 'clsx';
import { CalendarDays } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { en } from '../../i18n/en.js';
import { DASHBOARD_PERIODS, rangeFor, type DashboardPeriod, type DateRange } from './period.js';

const t = en.home.period;

const kigaliDay = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Kigali', month: 'short', day: 'numeric', year: 'numeric' });
/** "Dec 1, 2026 – Dec 10, 2026" (or a single day). Noon UTC is the same day in Kigali. */
export function rangeLabel(range: DateRange): string {
  const format = (iso: string) => kigaliDay.format(new Date(`${iso}T12:00:00Z`));
  return range.from === range.to ? format(range.from) : `${format(range.from)} – ${format(range.to)}`;
}

/** Day / Week / Month / Custom range selector for the dashboard (Kigali calendar days). */
export function PeriodFilter({
  period,
  range,
  onChange,
}: {
  period: DashboardPeriod;
  range: DateRange;
  onChange: (period: DashboardPeriod, range: DateRange) => void;
}) {
  const [customOpen, setCustomOpen] = useState(period === 'custom');
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [error, setError] = useState<string | null>(null);

  const choose = (next: DashboardPeriod) => {
    if (next === 'custom') {
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setError(null);
    onChange(next, rangeFor(next)!);
  };

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const custom = rangeFor('custom', undefined, { from, to });
    if (!custom) {
      setError(t.invalid);
      return;
    }
    setError(null);
    onChange('custom', custom);
  };

  const active = customOpen ? 'custom' : period;
  return (
    <div className="flex flex-col items-end gap-2">
      <div role="radiogroup" aria-label={t.label} className="inline-flex rounded-xl border border-slate-200/80 bg-white p-1 shadow-card">
        {DASHBOARD_PERIODS.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active === value}
            onClick={() => choose(value)}
            className={clsx(
              'rounded-lg px-3.5 py-1.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
              active === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100',
            )}
          >
            {t.options[value]}
          </button>
        ))}
      </div>
      {customOpen ? (
        <form onSubmit={apply} className="flex flex-wrap items-end justify-end gap-2" noValidate>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t.from}
            <input type="date" className="field-input mt-1 w-40" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} required />
          </label>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t.to}
            <input type="date" className="field-input mt-1 w-40" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} required />
          </label>
          <button type="submit" className="h-[38px] rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
            {t.apply}
          </button>
          {error && (
            <p role="alert" className="w-full text-right text-xs font-medium text-red-700">
              {error}
            </p>
          )}
        </form>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
          <span aria-live="polite">{rangeLabel(range)}</span>
        </p>
      )}
    </div>
  );
}
