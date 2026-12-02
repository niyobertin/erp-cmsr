import clsx from 'clsx';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { en } from '../../i18n/en.js';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('rounded-2xl border border-slate-200/80 bg-white shadow-card', className)}>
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
  const box = { sm: 'h-8 w-8 rounded-lg', md: 'h-12 w-12 rounded-xl', lg: 'h-16 w-16 rounded-2xl' }[
    size
  ];
  return (
    <span className={clsx('inline-flex shrink-0 items-center justify-center', box, tones[tone])}>
      {children}
    </span>
  );
}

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
    <Card className="flex items-center gap-4 p-5">
      <IconTile tone={tone}>{icon}</IconTile>
      <div className="min-w-0">
        <p className="text-2xl font-bold leading-tight text-slate-900">{value}</p>
        <p className="truncate text-sm text-slate-500">{label}</p>
      </div>
    </Card>
  );
}

export function PageHeader({
  icon,
  title,
  description,
  actions,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <IconTile size="lg">{icon}</IconTile>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[24px]">
            {title}
          </h1>
          {description && <p className="mt-0.5 text-slate-600">{description}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}

export function Badge({
  tone = 'blue',
  children,
}: {
  tone?: 'blue' | 'green' | 'slate' | 'amber' | 'red';
  children: ReactNode;
}) {
  const styles = {
    blue: 'bg-brand-50 text-brand-700 ring-brand-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
    red: 'bg-red-50 text-red-700 ring-red-100',
  }[tone];
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        styles,
      )}
    >
      {children}
    </span>
  );
}

export function LoadingState({ label = en.common.loading }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-slate-500">
      <Inbox className="h-8 w-8 text-slate-300" aria-hidden />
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
      className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
    >
      <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline">
          {en.common.retry}
        </button>
      )}
    </div>
  );
}
