import { CalendarDays, ChevronDown } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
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
  const fromRef = useRef<HTMLInputElement>(null);

  const choose = (next: DashboardPeriod) => {
    if (next === 'custom') {
      setCustomOpen(true);
      // Open the From date picker straight away (browsers without showPicker just focus the field).
      requestAnimationFrame(() => {
        const input = fromRef.current;
        if (!input) return;
        input.focus();
        try {
          input.showPicker?.();
        } catch {
          /* showPicker needs a user gesture in some browsers */
        }
      });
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
      <label className="relative flex h-control items-center rounded-control border border-line-input bg-white focus-within:border-brand-600 focus-within:shadow-[var(--focus-ring)]">
        <span className="sr-only">{t.label}</span>
        <CalendarDays className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" aria-hidden />
        <select
          value={active}
          onChange={(event) => choose(event.target.value as DashboardPeriod)}
          className="h-full appearance-none rounded-control bg-transparent pl-8 pr-8 text-sm font-medium text-ink focus:outline-none"
        >
          {DASHBOARD_PERIODS.map((value) => (
            <option key={value} value={value}>
              {t.options[value]}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden />
      </label>
      {customOpen ? (
        <form onSubmit={apply} className="flex flex-wrap items-end justify-end gap-2" noValidate>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t.from}
            <input ref={fromRef} type="date" className="field-input mt-1 w-40" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} required />
          </label>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t.to}
            <input type="date" className="field-input mt-1 w-40" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} required />
          </label>
          <button type="submit" className="h-control rounded-control bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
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
