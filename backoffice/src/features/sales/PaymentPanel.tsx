import type { ReactNode } from 'react';
import { en } from '../../i18n/en.js';
import { buildWholesalePayments, dueDateFor, type WholesalePayment } from './wholesale.js';

export type PaymentChoice = { credit: boolean; methodCd: string; payNow: string };
export const defaultPaymentChoice: PaymentChoice = { credit: false, methodCd: '01', payNow: '' };

const t = en.sales.wholesale;
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** How a wholesale invoice is paid: in full with one method, or partly on credit (CMSR-55). */
export function PaymentPanel({
  total,
  saleDay,
  termDays,
  methods,
  choice,
  onChange,
  children,
}: {
  total: string;
  saleDay: string;
  termDays: number;
  methods: { cd: string; name: string }[];
  choice: PaymentChoice;
  onChange: (choice: PaymentChoice) => void;
  children?: ReactNode;
}) {
  const payments = buildWholesalePayments({ total, ...choice });
  const credit = payments.find((payment) => payment.methodCd === '02');
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-4">
      <h3 className="text-sm font-semibold text-slate-800">{t.payment}</h3>
      <label className="block space-y-1 text-sm font-medium text-slate-700">
        <span>{t.method}</span>
        <select
          className="field-input w-full"
          value={choice.methodCd}
          onChange={(event) => onChange({ ...choice, methodCd: event.target.value })}
        >
          {methods.map((method) => (
            <option key={method.cd} value={method.cd}>
              {method.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={choice.credit}
          onChange={(event) => onChange({ ...choice, credit: event.target.checked })}
        />
        <span>
          <span className="block font-semibold text-slate-900">{t.sellOnCredit}</span>
          <span className="text-xs text-slate-500">{t.sellOnCreditHint}</span>
        </span>
      </label>
      {choice.credit && (
        <div className="space-y-2">
          <label className="block space-y-1 text-sm font-medium text-slate-700">
            <span>{t.payNow}</span>
            <input
              type="number"
              min="0"
              step="0.01"
              className="field-input w-full"
              value={choice.payNow}
              onChange={(event) => onChange({ ...choice, payNow: event.target.value })}
            />
          </label>
          <p className="text-sm text-slate-700">
            {t.onCredit}: <span className="font-mono font-semibold">{money(credit?.amount ?? '0')}</span>
            {credit && <span className="text-slate-500"> · {t.dueOn(dueDateFor(saleDay, termDays))}</span>}
          </p>
        </div>
      )}
      {children}
    </div>
  );
}

export type { WholesalePayment };
