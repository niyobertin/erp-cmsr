import { useEffect, useMemo, useRef, useState } from 'react';
import { Decimal } from '@cmsr/shared';
import { ApiErrorAlert } from './ApiErrorAlert.js';
import { FitText } from './FitText.js';
import { formatAmount } from './format.js';

export type PaymentRow = { methodCd: string; amount: string; reference: string };
const CASH = '01';

/**
 * Payment screen (CMSR-49): methods from RRA code class 07, cash tendered and change. Built as a list
 * of rows so split payments (step 41) only add rows; the API already accepts several.
 */
export function PaymentScreen({
  total,
  methods,
  paying,
  error,
  blockedReason,
  onPay,
  onClose,
}: {
  total: Decimal;
  methods: { cd: string; name: string }[];
  paying: boolean;
  error: unknown;
  blockedReason: string | null;
  onPay: (payments: PaymentRow[]) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<PaymentRow[]>([{ methodCd: CASH, amount: total.toFixed(2), reference: '' }]);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.select();
  }, []);

  const paid = useMemo(() => rows.reduce((sum, row) => sum.plus(/^\d+(\.\d{1,2})?$/.test(row.amount) ? row.amount : 0), new Decimal(0)), [rows]);
  const cash = rows.filter((row) => row.methodCd === CASH).reduce((sum, row) => sum.plus(/^\d+(\.\d{1,2})?$/.test(row.amount) ? row.amount : 0), new Decimal(0));
  const excess = paid.minus(total);
  const change = excess.greaterThan(0) ? Decimal.min(excess, cash) : new Decimal(0);
  const due = excess.isNegative() ? excess.abs() : new Decimal(0);
  const tooMuch = excess.greaterThan(cash);
  const canPay = !paying && !blockedReason && due.isZero() && !tooMuch && rows.some((row) => Number(row.amount) > 0);
  const totalText = formatAmount(total);
  const setRow = (index: number, patch: Partial<PaymentRow>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const quick = [total, ...[1000, 2000, 5000, 10000, 20000, 50000].map((note) => new Decimal(Math.ceil(total.toNumber() / note) * note))]
    .filter((value, index, all) => all.findIndex((other) => other.equals(value)) === index)
    .slice(0, 5);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div className="grid max-h-[calc(100vh-32px)] w-full max-w-xl gap-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-pop" role="dialog" aria-modal="true" aria-label="Payment" onMouseDown={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-bold text-slate-900">Payment</h2>
          <button type="button" className="h-11 rounded-xl border border-slate-300 px-4 font-semibold text-slate-600 hover:bg-slate-50" onClick={onClose} aria-label="Close payment (Esc)">
            Esc
          </button>
        </div>
        <div className="flex items-baseline justify-between gap-4 font-bold text-slate-900">
          <span>Total</span>
          <span className="min-w-0 flex-1 text-right">
            <FitText max={36} min={14} className="font-mono" testId="pay-total">
              {totalText}
            </FitText>
          </span>
        </div>
        {rows.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_180px_auto] gap-2">
            <select className="h-14 w-full rounded-xl border border-slate-300 px-3 text-lg" aria-label="Payment method" value={row.methodCd} onChange={(event) => setRow(index, { methodCd: event.target.value })}>
              {methods.map((method) => (
                <option key={method.cd} value={method.cd}>
                  {method.name}
                </option>
              ))}
            </select>
            <input
              ref={index === 0 ? first : undefined}
              aria-label={row.methodCd === CASH ? 'Cash tendered' : 'Amount'}
              className="h-14 w-full rounded-xl border border-slate-300 px-4 text-right font-mono text-xl"
              inputMode="decimal"
              value={row.amount}
              onChange={(event) => /^\d{0,16}(\.\d{0,2})?$/.test(event.target.value) && setRow(index, { amount: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && canPay) onPay(rows);
              }}
            />
            <button type="button" className="h-14 w-14 rounded-xl border border-red-200 text-red-600 disabled:opacity-40" disabled={rows.length === 1} onClick={() => setRows((current) => current.filter((_, i) => i !== index))} aria-label="Remove payment line">
              ✕
            </button>
          </div>
        ))}
        {rows[0]?.methodCd === CASH && (
          <div className="flex flex-wrap gap-2" aria-label="Quick cash amounts">
            {quick.map((value) => (
              <button key={value.toString()} type="button" className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-4 font-mono font-semibold text-slate-700 hover:border-brand-300" onClick={() => setRow(0, { amount: value.toFixed(2) })}>
                {formatAmount(value)}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="h-11 rounded-xl border border-dashed border-slate-300 font-semibold text-slate-600 hover:border-brand-300 hover:text-brand-700" onClick={() => setRows((current) => [...current, { methodCd: '06', amount: due.isZero() ? '' : due.toFixed(2), reference: '' }])}>
          + Add payment method
        </button>
        {change.greaterThan(0) && (
          <div className="flex justify-between text-2xl font-bold text-emerald-700" data-testid="change">
            <span>Change</span>
            <span className="font-mono">{formatAmount(change)}</span>
          </div>
        )}
        {due.greaterThan(0) && (
          <div className="flex justify-between text-lg font-bold text-red-700">
            <span>Still to pay</span>
            <span className="font-mono">{formatAmount(due)}</span>
          </div>
        )}
        {tooMuch && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">Only cash can be more than the total.</div>}
        <ApiErrorAlert error={error} />
        {blockedReason && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{blockedReason}</div>}
        <button type="button" className="h-16 rounded-xl bg-gradient-to-b from-brand-600 to-brand-700 text-xl font-bold text-white shadow-sm hover:from-brand-500 hover:to-brand-600 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300" disabled={!canPay} onClick={() => onPay(rows)}>
          {paying ? 'Signing with the VSDC…' : `Pay ${totalText}`}
        </button>
      </div>
    </div>
  );
}
