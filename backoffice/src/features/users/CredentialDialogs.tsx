import { Check, Copy, KeyRound, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, pinValueSchema, type UserDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useResetPassword, useSetPin } from './api.js';
import { useConfirm } from '../../components/ui/feedback.js';

const displayName = (user: UserDto) => user.fullName ?? user.username;
const message = (caught: unknown) =>
  caught instanceof ApiClientError ? caught.message : en.common.error;

/**
 * Two steps: confirm, then show the one-time temporary password from the API. It lives only in this
 * component's state and is gone when the dialog closes.
 */
export function ResetPasswordDialog({
  open,
  user,
  onClose,
  onDone,
}: {
  open: boolean;
  user: UserDto;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  const reset = useResetPassword();
  const [temporary, setTemporary] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setError(null);
    try {
      setTemporary((await reset.mutateAsync(user.id)).temporaryPassword);
    } catch (caught) {
      setError(message(caught));
    }
  };
  const finish = () => {
    setTemporary(null);
    onDone(en.users.passwordReset(displayName(user)));
  };
  const copy = async () => {
    if (!temporary) return;
    await navigator.clipboard.writeText(temporary);
    setCopied(true);
  };

  return (
    <Dialog
      open={open}
      onClose={temporary ? finish : onClose}
      title={temporary ? en.users.tempTitle : en.users.resetTitle(displayName(user))}
    >
      {temporary ? (
        <div className="space-y-4 p-5">
          <p className="text-sm text-slate-600">{en.users.tempText(displayName(user))}</p>
          <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
            <code
              className="flex-1 select-all font-mono text-xl font-bold tracking-[0.15em] text-slate-900"
              data-testid="temporary-password"
            >
              {temporary}
            </code>
            <Button
              variant="secondary"
              icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              onClick={() => void copy()}
            >
              {copied ? en.users.copied : en.users.copy}
            </Button>
          </div>
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <Button onClick={finish}>{en.users.tempDone}</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 p-5">
          <p className="text-sm text-slate-600">{en.users.resetText}</p>
          {error && <ErrorState message={error} />}
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button variant="secondary" onClick={onClose}>
              {en.common.cancel}
            </Button>
            <Button
              autoFocus
              disabled={reset.isPending}
              icon={<KeyRound className="h-4 w-4" />}
              onClick={() => void generate()}
            >
              {reset.isPending ? en.common.saving : en.users.resetButton}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function PinDialog({
  open,
  user,
  onClose,
  onDone,
}: {
  open: boolean;
  user: UserDto;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  const setPin = useSetPin();
  const confirm = useConfirm();
  const [pin, setPinValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async (value: string | null) => {
    setError(null);
    if (value !== null) {
      const parsed = pinValueSchema.safeParse(value);
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? en.common.error);
    }
    try {
      await setPin.mutateAsync({ id: user.id, pin: value });
      onDone(
        value === null
          ? en.users.pinRemoved(displayName(user))
          : en.users.pinSaved(displayName(user)),
      );
    } catch (caught) {
      setError(message(caught));
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title={en.users.pinTitle(displayName(user))}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(pin);
        }}
        noValidate
        className="space-y-4 p-5"
      >
        <p className="text-sm text-slate-600">{en.users.pinText}</p>
        <Field
          label={en.users.newPin}
          required
          error={error ?? undefined}
          hint={en.users.fields.pinHint}
        >
          <input
            className="field-input font-mono tracking-[0.4em]"
            type="password"
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            autoFocus
            value={pin}
            onChange={(event) => setPinValue(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
        <div className="flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-4">
          {user.hasPin ? (
            <Button
              variant="danger"
              disabled={setPin.isPending}
              icon={<Trash2 className="h-4 w-4" />}
              onClick={async () => {
                const ok = await confirm({
                  title: en.users.removePinConfirm.title,
                  message: en.users.removePinConfirm.text(displayName(user)),
                  confirmLabel: en.users.removePin,
                });
                if (ok) await save(null);
              }}
            >
              {en.users.removePin}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <Button variant="secondary" onClick={onClose}>
              {en.common.cancel}
            </Button>
            <Button type="submit" disabled={setPin.isPending} icon={<Save className="h-4 w-4" />}>
              {setPin.isPending ? en.common.saving : en.users.savePin}
            </Button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}
