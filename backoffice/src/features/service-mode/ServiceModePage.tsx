import { AlertTriangle, Wrench } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiClientError, PERMISSIONS, ADMIN_ROLE_NAME, tinSchema } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useServiceStatus, useTinReset } from './api.js';

const t = en.serviceMode;

/** Settings › Service mode (CMSR-21): the only place the company TIN can change. Admin only, and only when the server enables it. */
export function ServiceModePage() {
  const { user } = useAuth();
  const status = useServiceStatus();
  const reset = useTinReset();
  const confirm = useConfirm();
  const toast = useToast();
  const [newTin, setNewTin] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.roleName === ADMIN_ROLE_NAME;
  const tinError = newTin && !tinSchema.safeParse(newTin).success ? t.tinInvalid : undefined;
  const typedOk = status.data?.confirmText != null && confirmText === status.data.confirmText;
  const canSubmit = typedOk && tinSchema.safeParse(newTin).success && !reset.isPending;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!status.data?.currentTin || !canSubmit) return;
    setError(null);
    const ok = await confirm({
      title: t.finalTitle,
      message: t.finalMessage(status.data.currentTin, newTin),
      confirmLabel: t.finalConfirm,
    });
    if (!ok) return;
    try {
      const result = await reset.mutateAsync({ newTin, confirmText });
      toast.success(t.done(result.newTin, result.backupFile));
      setNewTin('');
      setConfirmText('');
      await status.refetch();
    } catch (caught) {
      setError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={[PERMISSIONS.SETTINGS_MANAGE]} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Wrench className="h-8 w-8" />} title={t.title} description={t.intro} />
        {status.isLoading && <LoadingState />}
        {status.isError && <ErrorState onRetry={() => void status.refetch()} />}
        {status.data && !isAdmin && <ErrorState message={t.adminOnly} />}
        {status.data && isAdmin && !status.data.enabled && (
          <Card className="p-5 text-sm text-slate-600">{t.disabled}</Card>
        )}
        {status.data?.enabled && isAdmin && (
          <Card className="space-y-5 border-red-200 p-5">
            <div className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                <AlertTriangle className="h-4 w-4" aria-hidden />
              </span>
              <div>
                <h2 className="font-semibold text-red-700">{t.dangerTitle}</h2>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-600">
                  {t.consequences.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
            <form onSubmit={(event) => void submit(event)} className="max-w-md space-y-4">
              <p className="text-sm text-slate-600">
                {t.currentTin} <span className="font-mono font-semibold">{status.data.currentTin}</span>
              </p>
              <Field label={t.newTin} required error={tinError}>
                <input className="field-input font-mono" inputMode="numeric" maxLength={9} value={newTin} onChange={(e) => setNewTin(e.target.value.trim())} />
              </Field>
              <Field label={t.typeToConfirm(status.data.confirmText ?? '')} required>
                <input className="field-input font-mono" autoComplete="off" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
              </Field>
              {error && <ErrorState message={error} />}
              <Button type="submit" variant="dangerSolid" disabled={!canSubmit}>
                {reset.isPending ? t.working : t.submit}
              </Button>
            </form>
          </Card>
        )}
      </div>
    </Can>
  );
}
