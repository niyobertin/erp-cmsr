import clsx from 'clsx';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { en } from '../../i18n/en.js';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('rounded-card border border-line bg-white shadow-card', className)}>
      {children}
    </div>
  );
}

type Tone = 'blue' | 'green' | 'violet' | 'amber' | 'slate';

const tones: Record<Tone, string> = {
  blue: 'bg-brand-50 text-brand-600',
  green: 'bg-emerald-50 text-emerald-600',
  violet: 'bg-violet-50 text-violet-600',
  amber: 'bg-amber-50 text-amber-600',
  slate: 'bg-slate-100 text-slate-600',
};

/** Rounded tinted square holding an icon. */
export function IconTile({
  tone = 'blue',
  size = 'md',
  children,
}: {
  tone?: Tone;
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}) {
  const box = { sm: 'h-7 w-7 rounded-md', md: 'h-9 w-9 rounded-lg', lg: 'h-10 w-10 rounded-lg' }[
    size
  ];
  return (
    <span className={clsx('inline-flex shrink-0 items-center justify-center', box, tones[tone])}>
      {children}
    </span>
  );
}

/** Compact KPI card: 12px label, 22-24px value, small icon. */
export function StatCard({
  icon,
  tone,
  value,
  label,
}: {
  icon: ReactNode;
  tone: Tone;
  value: ReactNode;
  label: string;
}) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <IconTile tone={tone} size="sm">
        {icon}
      </IconTile>
      <div className="min-w-0">
        <p className="truncate text-xs text-ink-muted">{label}</p>
        <p className="text-2xl font-semibold leading-[30px] tabular-nums text-ink">{value}</p>
      </div>
    </Card>
  );
}

/**
 * Page title row: 21px/600 title, one muted helper line, actions on the right. No icon box (the icon prop is kept so
 * pages need no change, but the page title carries the hierarchy now).
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-0.5 max-w-3xl text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({
  tone = 'blue',
  children,
}: {
  tone?: 'blue' | 'green' | 'slate' | 'amber' | 'red' | 'purple' | 'teal';
  children: ReactNode;
}) {
  const styles = {
    blue: 'bg-brand-50 text-brand-700 ring-brand-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
    red: 'bg-red-50 text-red-700 ring-red-100',
    purple: 'bg-violet-50 text-violet-700 ring-violet-100',
    teal: 'bg-teal-50 text-teal-700 ring-teal-100',
  }[tone];
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 text-2xs font-medium ring-1 ring-inset',
        styles,
      )}
    >
      {children}
    </span>
  );
}

export function LoadingState({ label = en.common.loading }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-8 text-sm text-ink-muted">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-ink-muted">
      <Inbox className="h-6 w-6 text-slate-300" aria-hidden />
      {message}
    </div>
  );
}

export function ErrorState({
  message = en.common.error,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline">
          {en.common.retry}
        </button>
      )}
    </div>
  );
}
