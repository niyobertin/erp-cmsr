import clsx from 'clsx';
import { useId } from 'react';
import { en } from '../../i18n/en.js';

/** Layered-stack mark plus the product name. `tone="light"` for dark backgrounds. */
export function Logo({
  tone = 'light',
  showName = true,
  className,
}: {
  tone?: 'light' | 'dark';
  showName?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <span className={clsx('inline-flex items-center gap-3', className)}>
      <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden>
        <defs>
          <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#93b6fd" />
            <stop offset="1" stopColor="#3b6cf5" />
          </linearGradient>
          <linearGradient id={`${id}-low`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3b6cf5" />
            <stop offset="1" stopColor="#1844c6" />
          </linearGradient>
        </defs>
        <path d="M20 26.5 4 18.8l4.2-2 11.8 5.7 11.8-5.7 4.2 2L20 26.5Z" fill={`url(#${id}-low)`} />
        <path
          d="M20 33 4 25.3l4.2-2L20 29l11.8-5.7 4.2 2L20 33Z"
          fill={`url(#${id}-low)`}
          opacity=".75"
        />
        <path d="M20 4 4 11.8 20 19.5l16-7.7L20 4Z" fill={`url(#${id}-top)`} />
      </svg>
      {showName && (
        <span
          className={clsx(
            'text-[20px] font-extrabold tracking-tight',
            tone === 'light' ? 'text-white' : 'text-slate-900',
          )}
        >
          {en.app.name}
        </span>
      )}
    </span>
  );
}
