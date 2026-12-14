import clsx from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSolid';
type Size = 'xs' | 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 disabled:bg-brand-400',
  secondary: 'border border-line-input bg-white text-ink-label hover:border-line-hover hover:bg-surface-hover active:bg-slate-100',
  ghost: 'text-slate-600 hover:bg-slate-100 active:bg-slate-200',
  danger: 'border border-red-200 bg-white text-red-600 hover:bg-red-50 active:bg-red-100',
  dangerSolid: 'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 disabled:bg-red-400',
};

/** Heights 26 / 30 / 34 / 38 px, side padding 8 / 10 / 12 / 16 px, icons 14-16 px with a 6px gap. */
const sizes: Record<Size, string> = {
  xs: 'h-control-xs gap-1.5 px-2 text-xs [&>svg]:h-3.5 [&>svg]:w-3.5',
  sm: 'h-control-sm gap-1.5 px-2.5 text-xs [&>svg]:h-3.5 [&>svg]:w-3.5',
  md: 'h-control gap-1.5 px-3 text-sm [&>svg]:h-4 [&>svg]:w-4',
  lg: 'h-control-lg gap-1.5 px-4 text-sm [&>svg]:h-4 [&>svg]:w-4',
};

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
};

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  className,
  children,
  type = 'button',
  ...rest
}: Props) {
  return (
    <button
      type={type}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-control font-medium leading-[18px] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

/** Square icon-only button with an accessible label. */
export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx(
        'relative inline-flex h-control-sm w-control-sm items-center justify-center rounded-control text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 [&>svg]:h-4 [&>svg]:w-4',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
