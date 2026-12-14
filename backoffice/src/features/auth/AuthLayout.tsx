import { Eye, EyeOff, Globe } from 'lucide-react';
import { forwardRef, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Logo } from '../../components/shell/Logo.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { LoginHero } from './LoginHero.js';

/** Hero on the left, a card on the right: the frame of every signed-out screen. */
export function AuthLayout({
  title,
  subtitle,
  children,
  wide,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="grid min-h-screen bg-canvas lg:h-screen lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:overflow-hidden">
      <LoginHero />

      {/* Fits one screen at 1366×768; scrolls inside this column only on very short windows. */}
      <section className="relative flex flex-col px-4 py-4 sm:px-8 lg:overflow-y-auto">
        <div className="flex items-center justify-between lg:absolute lg:right-8 lg:top-4 lg:z-10">
          <Logo tone="dark" className="lg:hidden" />
          <SearchSelect
            className="w-44"
            aria-label={en.login.language}
            value="en"
            onChange={() => undefined}
            icon={<Globe className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />}
            triggerClassName="h-10 w-full border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
            options={[
              { value: 'en', label: 'English' },
              { value: 'rw', label: 'Kinyarwanda', disabled: true, tag: en.nav.soon },
              { value: 'fr', label: 'Français', disabled: true, tag: en.nav.soon },
            ]}
          />
        </div>

        <div className="flex flex-1 items-center justify-center py-4 lg:py-6">
          <div
            className={`relative w-full ${wide ? 'max-w-[600px]' : 'max-w-[500px]'} overflow-hidden rounded-dialog border border-line bg-white px-6 pb-10 pt-6 shadow-dialog sm:px-8`}
          >
            <div className="flex justify-center">
              <Logo tone="dark" />
            </div>
            <h2 className="mt-3 text-center text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-center text-sm text-ink-muted">{subtitle}</p>}
            {children}
            <Hills />
          </div>
        </div>
      </section>
    </div>
  );
}

function Hills() {
  return (
    <svg
      className="pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full text-brand-300"
      viewBox="0 0 520 64"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path
        d="M0 64V44c60-18 100-24 150-10s80 8 120-14 90-26 130 0 80 30 120 14v30Z"
        fill="currentColor"
        opacity=".35"
      />
      <path
        d="M0 64V54c80-14 140-12 200 0s120 4 180-8 100-2 140 8v10Z"
        fill="currentColor"
        opacity=".45"
      />
    </svg>
  );
}

/** Label with an icon above a large input, as on the sign-in card. */
export function AuthField({
  id,
  label,
  icon,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  icon?: ReactNode;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-label"
      >
        {icon} {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-xs leading-4 text-red-600">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>
      )}
    </div>
  );
}

/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function PasswordInput(props, ref) {
    const [visible, setVisible] = useState(false);
    return (
      <div className="relative">
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          className="field-input pr-10"
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          aria-label={visible ? en.login.hidePassword : en.login.showPassword}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-700"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    );
  },
);

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      {children}
    </p>
  );
}
