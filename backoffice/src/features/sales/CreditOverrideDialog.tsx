import { useState, type FormEvent } from 'react';
import { ApiClientError, overrideRequestSchema, type CreditLimitExceededDetails } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { en } from '../../i18n/en.js';
import { requestCreditOverride } from './api.js';

const t = en.sales.override;
const money = (value: string) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Manager approval for a credit sale above the customer's limit (CMSR-40). The manager types their username,
 * POS PIN and a reason; on success the caller gets a single-use token to send with the sale.
 */
export function CreditOverrideDialog({
  details,
  onApproved,
  onClose,
}: {
  details: CreditLimitExceededDetails | null;
  onApproved: (token: string, managerName: string) => void;
  onClose: () => void;
}) {
  const [managerUsername, setManagerUsername] = useState('');
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setPin('');
    setServerError(null);
    setErrors({});
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!details) return;
    setServerError(null);
    const parsed = overrideRequestSchema.safeParse({ managerUsername, pin, reason, customerId: details.customerId });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const approved = await requestCreditOverride(parsed.data);
      setPin('');
      onApproved(approved.overrideToken, approved.managerName);
    } catch (caught) {
      setPin('');
      setServerError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={details !== null} onClose={close} title={t.title} className="max-w-md">
      {details && (
        <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
          <p className="text-sm text-slate-600">{details.noCredit ? t.noCredit : t.intro}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <dt className="text-slate-500">{t.limit}</dt>
            <dd className="text-right font-mono">{money(details.limit)}</dd>
            <dt className="text-slate-500">{t.outstanding}</dt>
            <dd className="text-right font-mono">{money(details.outstanding)}</dd>
            <dt className="text-slate-500">{t.available}</dt>
            <dd className="text-right font-mono">{money(details.available)}</dd>
            <dt className="font-semibold text-slate-700">{t.thisSale}</dt>
            <dd className="text-right font-mono font-semibold text-red-700">{money(details.creditAmount)}</dd>
          </dl>
          <Field label={t.manager} required error={errors.managerUsername}>
            <input className="field-input" autoComplete="off" autoFocus value={managerUsername} onChange={(event) => setManagerUsername(event.target.value)} />
          </Field>
          <Field label={t.pin} required error={errors.pin}>
            <input className="field-input font-mono" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value)} />
          </Field>
          <Field label={t.reason} required error={errors.reason} hint={t.reasonHint}>
            <textarea className="field-input" rows={2} maxLength={400} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
          {serverError && <ErrorState message={serverError} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close} disabled={busy}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t.approving : t.approve}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
