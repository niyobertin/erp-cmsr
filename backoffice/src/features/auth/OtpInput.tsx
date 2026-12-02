import { useRef } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { en } from '../../i18n/en.js';

const LENGTH = 6;

/** Six one-digit boxes for an emailed code. Typing moves forward, Backspace moves back, paste fills all. */
export function OtpInput({
  value,
  onChange,
  invalid,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: LENGTH }, (_, i) => value[i] ?? '');
  const focus = (index: number) => refs.current[Math.max(0, Math.min(LENGTH - 1, index))]?.focus();

  const setDigit = (index: number, digit: string) => {
    const next = [...digits];
    next[index] = digit;
    onChange(next.join('').slice(0, LENGTH));
  };

  const onInput = (index: number, raw: string) => {
    const typed = raw.replace(/\D/g, '');
    if (!typed) return setDigit(index, '');
    if (typed.length > 1) {
      // Autofill (e.g. one-time-code suggestion) can put the whole code in one box.
      const merged = (digits.slice(0, index).join('') + typed).slice(0, LENGTH);
      onChange(merged);
      focus(merged.length);
      return;
    }
    setDigit(index, typed);
    focus(index + 1);
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !digits[index]) {
      event.preventDefault();
      setDigit(index - 1, '');
      focus(index - 1);
    } else if (event.key === 'ArrowLeft') focus(index - 1);
    else if (event.key === 'ArrowRight') focus(index + 1);
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!pasted) return;
    event.preventDefault();
    onChange(pasted);
    focus(pasted.length);
  };

  return (
    <div
      className="flex justify-between gap-2 sm:gap-3"
      role="group"
      aria-label={en.auth.verify.codeLabel}
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element;
          }}
          value={digit}
          onChange={(event) => onInput(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={onPaste}
          onFocus={(event) => event.target.select()}
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          autoFocus={autoFocus && index === 0}
          disabled={disabled}
          aria-label={en.auth.verify.digit(index + 1)}
          aria-invalid={invalid}
          className={`h-12 w-full min-w-0 rounded-xl border bg-white text-center font-mono text-2xl font-bold text-slate-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 sm:h-14 ${
            invalid ? 'border-red-400' : 'border-slate-300'
          }`}
        />
      ))}
    </div>
  );
}
