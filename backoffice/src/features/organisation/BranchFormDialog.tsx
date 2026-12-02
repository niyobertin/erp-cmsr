import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  ApiClientError,
  createBranchSchema,
  type BranchDto,
  type CreateBranchInput,
} from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useSaveBranch } from './api.js';
import { useConfirm } from '../../components/ui/feedback.js';

type TextKey =
  'province' | 'district' | 'sector' | 'location' | 'managerName' | 'managerTel' | 'managerEmail';

const toValues = (branch: BranchDto | null, firstBranch: boolean): CreateBranchInput => ({
  bhfId: branch?.bhfId ?? (firstBranch ? '00' : ''),
  name: branch?.name ?? (firstBranch ? en.branches.hq : ''),
  province: branch?.province ?? '',
  district: branch?.district ?? '',
  sector: branch?.sector ?? '',
  location: branch?.location ?? '',
  managerName: branch?.managerName ?? '',
  managerTel: branch?.managerTel ?? '',
  managerEmail: branch?.managerEmail ?? '',
  topMessage: branch?.topMessage ?? '',
  bottomMessage: branch?.bottomMessage ?? '',
  active: branch?.active ?? true,
});

export function BranchFormDialog({
  open,
  companyId,
  branch,
  firstBranch,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  branch: BranchDto | null;
  /** No branch exists yet: the form starts as the head office (00). */
  firstBranch: boolean;
  onClose: () => void;
  onSaved: (branch: BranchDto) => void;
}) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={branch ? en.branches.editBranch : en.branches.newBranch}
    >
      <BranchForm
        companyId={companyId}
        branch={branch}
        firstBranch={firstBranch}
        onCancel={onClose}
        onSaved={onSaved}
        stickyFooter
        className="p-5"
      />
    </Drawer>
  );
}

/** The branch form itself, used in the dialog and in the first-run setup. */
export function BranchForm({
  companyId,
  branch,
  firstBranch,
  onCancel,
  onSaved,
  submitLabel,
  className,
  stickyFooter = false,
}: {
  companyId: string;
  branch: BranchDto | null;
  firstBranch: boolean;
  onCancel?: () => void;
  onSaved: (branch: BranchDto) => void;
  submitLabel?: string;
  className?: string;
  /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
  stickyFooter?: boolean;
}) {
  const save = useSaveBranch(companyId);
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CreateBranchInput>({
    resolver: zodResolver(createBranchSchema),
    values: toValues(branch, firstBranch),
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (raw) => {
    // Already validated by the resolver; parsing again gives the schema's output types.
    const { bhfId, ...rest } = createBranchSchema.parse(raw);
    setError(null);
    if (branch?.active && rest.active === false) {
      const ok = await confirm({
        title: en.branches.deactivateConfirm.title,
        message: en.branches.deactivateConfirm.text(branch.name),
        confirmLabel: en.branches.deactivateConfirm.button,
      });
      if (!ok) return;
    }
    try {
      onSaved(
        await save.mutateAsync(
          branch ? { id: branch.id, values: rest } : { values: { bhfId, ...rest } },
        ),
      );
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  const text = (key: TextKey, type = 'text') => (
    <Field label={en.branches.fields[key]} error={errors[key]?.message}>
      <input className="field-input" type={type} {...form.register(key)} />
    </Field>
  );

  return (
    <form onSubmit={onSubmit} noValidate className={clsx('space-y-5', className)}>
      {error && <ErrorState message={error} />}
      {firstBranch && !branch && (
        <p className="rounded-lg bg-brand-50 px-3 py-2.5 text-sm text-brand-800">
          {en.branches.hqFirst}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
        <Field
          label={en.branches.fields.bhfId}
          required={!branch}
          error={errors.bhfId?.message}
          hint={branch ? en.branches.bhfLocked : en.branches.fields.bhfIdHint}
        >
          <input
            className="field-input font-mono"
            inputMode="numeric"
            maxLength={2}
            readOnly={Boolean(branch) || firstBranch}
            {...form.register('bhfId')}
          />
        </Field>
        <Field label={en.branches.fields.name} required error={errors.name?.message}>
          <input className="field-input" {...form.register('name')} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text('province')}
        {text('district')}
        {text('sector')}
        {text('location')}
        {text('managerName')}
        {text('managerTel', 'tel')}
        {text('managerEmail', 'email')}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={en.branches.fields.topMessage}
          error={errors.topMessage?.message}
          hint={en.branches.fields.messageHint}
        >
          <input className="field-input" maxLength={20} {...form.register('topMessage')} />
        </Field>
        <Field
          label={en.branches.fields.bottomMessage}
          error={errors.bottomMessage?.message}
          hint={en.branches.fields.messageHint}
        >
          <input className="field-input" maxLength={20} {...form.register('bottomMessage')} />
        </Field>
      </div>
      {branch && !branch.isHq && (
        <label className="flex items-center gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
            {...form.register('active')}
          />
          {en.branches.fields.active}
        </label>
      )}
      <div
        className={clsx(
          'flex justify-end gap-3 border-t border-slate-100 pt-4',
          stickyFooter && 'drawer-footer',
        )}
      >
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {en.common.cancel}
          </Button>
        )}
        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          icon={<Save className="h-4 w-4" />}
        >
          {form.formState.isSubmitting
            ? en.common.saving
            : (submitLabel ?? (branch ? en.common.save : en.branches.newBranch))}
        </Button>
      </div>
    </form>
  );
}
