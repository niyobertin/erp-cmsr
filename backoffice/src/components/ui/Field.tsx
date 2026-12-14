import clsx from 'clsx';
import type { ReactNode } from 'react';

/** Label + control + error/hint, the one layout for every form field. */
export function Field({
  label,
  required,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={clsx('block', error && 'field-has-error', className)}>
      <span className="mb-1.5 block text-xs font-medium text-ink-label">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {error ? (
        <span role="alert" className="mt-1 block text-xs leading-4 text-red-600">
          {error}
        </span>
      ) : (
        hint && <span className="mt-1 block text-xs leading-4 text-ink-muted">{hint}</span>
      )}
    </label>
  );
}

/** Read-only label/value pair for detail cards. */
export function Detail({
  label,
  value,
  mono,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className={clsx('mt-0.5 truncate text-sm text-ink', mono && 'font-mono')}>
        {value ?? '—'}
      </dd>
    </div>
  );
}
