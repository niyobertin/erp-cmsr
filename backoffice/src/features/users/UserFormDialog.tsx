import clsx from 'clsx';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import {
  ApiClientError,
  USERNAME_MAX,
  createUserSchema,
  updateUserSchema,
  type UserDto,
  type UserOptionsDto,
} from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useCreateUser, useUpdateUser } from './api.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm } from '../../components/ui/feedback.js';

/**
 * One form for create and edit. Create needs username + password (+ optional PIN); edit changes the
 * name, contact details, role, branches and status. Both reuse the shared API schemas.
 */
type FormValues = {
  username: string;
  fullName: string;
  phone: string;
  email: string;
  password: string;
  pin: string;
  roleId: string;
  branchIds: string[];
  active: boolean;
};

/** Validates with the API's own schema for the mode (create or edit) and maps issues to fields. */
function resolverFor(editing: boolean): Resolver<FormValues> {
  return (values) => {
    const result = (editing ? updateUserSchema : createUserSchema).safeParse(values);
    if (result.success) return { values, errors: {} };
    const errors: FieldErrors<FormValues> = {};
    for (const issue of result.error.issues) {
      const key = issue.path[0] as keyof FormValues;
      errors[key] ??= { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
  };
}

export function UserFormDialog({
  open,
  user,
  options,
  onClose,
  onSaved,
}: {
  open: boolean;
  user: UserDto | null;
  options: UserOptionsDto;
  onClose: () => void;
  onSaved: (user: UserDto, created: boolean) => void;
}) {
  const create = useCreateUser();
  const update = useUpdateUser();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: resolverFor(Boolean(user)),
    values: {
      username: user?.username ?? '',
      fullName: user?.fullName ?? '',
      phone: user?.phone ?? '',
      email: user?.email ?? '',
      password: '',
      pin: '',
      roleId: user?.roleId ?? '',
      // Only branches that exist can be kept; assignments to missing branches are dropped on save.
      branchIds: user
        ? user.branches
            .map((branch) => branch.id)
            .filter((id) => options.branches.some((branch) => branch.id === id))
        : options.branches.length === 1
          ? [options.branches[0]!.id]
          : [],
      active: user?.active ?? true,
    },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (raw) => {
    setError(null);
    if (user?.active && !raw.active) {
      const ok = await confirm({
        title: en.users.deactivateConfirm.title,
        message: en.users.deactivateConfirm.text(user.fullName ?? user.username),
        confirmLabel: en.users.deactivateConfirm.button,
      });
      if (!ok) return;
    }
    try {
      if (user) {
        onSaved(
          await update.mutateAsync({ id: user.id, values: updateUserSchema.parse(raw) }),
          false,
        );
      } else {
        onSaved(await create.mutateAsync(createUserSchema.parse(raw)), true);
      }
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'USERNAME_TAKEN')
        return form.setError('username', { message: caught.message });
      if (caught instanceof ApiClientError && caught.code === 'EMAIL_TAKEN')
        return form.setError('email', { message: caught.message });
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={user ? en.users.editUser : en.users.newUser}
      className="max-w-2xl"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5 p-5">
        {error && <ErrorState message={error} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={en.users.fields.username}
            required={!user}
            error={errors.username?.message}
            hint={user ? en.users.usernameLocked : en.users.fields.usernameHint}
          >
            <input
              className="field-input font-mono"
              autoComplete="off"
              maxLength={USERNAME_MAX}
              readOnly={Boolean(user)}
              {...form.register('username')}
            />
          </Field>
          <Field label={en.users.fields.fullName} required error={errors.fullName?.message}>
            <input className="field-input" autoComplete="off" {...form.register('fullName')} />
          </Field>
          <Field
            label={en.users.fields.phone}
            error={errors.phone?.message}
            hint={en.users.fields.phoneHint}
          >
            <input
              className="field-input"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={16}
              {...form.register('phone')}
            />
          </Field>
          <Field
            label={en.users.fields.email}
            error={errors.email?.message}
            hint={en.users.fields.emailHint}
          >
            <input
              className="field-input"
              type="email"
              autoComplete="off"
              {...form.register('email')}
            />
          </Field>
          {!user && (
            <>
              <Field
                label={en.users.fields.password}
                required
                error={errors.password?.message}
                hint={en.users.fields.passwordHint}
              >
                <input
                  className="field-input"
                  type="password"
                  autoComplete="new-password"
                  {...form.register('password')}
                />
              </Field>
              <Field
                label={en.users.fields.pin}
                error={errors.pin?.message}
                hint={en.users.fields.pinHint}
              >
                <input
                  className="field-input font-mono"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="off"
                  {...form.register('pin')}
                />
              </Field>
            </>
          )}
          <Field label={en.users.fields.role} required error={errors.roleId?.message}>
            <Controller
              control={form.control}
              name="roleId"
              render={({ field, fieldState }) => (
                <SearchSelect
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  invalid={Boolean(fieldState.error)}
                  placeholder={en.users.fields.chooseRole}
                  options={options.roles.map((role) => ({
                    value: role.id,
                    label: role.name,
                    tag: role.isSystem ? en.roles.system : undefined,
                  }))}
                />
              )}
            />
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-slate-800">
            {en.users.fields.branches} <span className="text-red-500">*</span>
          </legend>
          <p className="mb-2 text-xs text-slate-500">{en.users.fields.branchesHint}</p>
          {options.branches.length === 0 ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              {en.users.noBranches}
            </p>
          ) : (
            <Controller
              control={form.control}
              name="branchIds"
              render={({ field }) => (
                <div className="grid gap-2 sm:grid-cols-2">
                  {options.branches.map((branch) => {
                    const checked = field.value.includes(branch.id);
                    return (
                      <label
                        key={branch.id}
                        className={clsx(
                          'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition',
                          checked
                            ? 'border-brand-300 bg-brand-50/60'
                            : 'border-slate-200 hover:bg-slate-50',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
                          checked={checked}
                          onChange={(event) =>
                            field.onChange(
                              event.target.checked
                                ? [...field.value, branch.id]
                                : field.value.filter((id) => id !== branch.id),
                            )
                          }
                        />
                        <code className="rounded bg-slate-100 px-1.5 text-slate-600">
                          {branch.bhfId}
                        </code>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-slate-800">
                            {branch.name}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {branch.companyName}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            />
          )}
          {errors.branchIds?.message && (
            <span className="mt-1 block text-xs text-red-600">{errors.branchIds.message}</span>
          )}
        </fieldset>

        {user && (
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
              {...form.register('active')}
            />
            <span>
              <span className="block font-medium">{en.users.fields.active}</span>
              <span className="block text-xs text-slate-500">{en.users.fields.activeHint}</span>
            </span>
          </label>
        )}

        <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
          <Button variant="secondary" onClick={onClose}>
            {en.common.cancel}
          </Button>
          <Button
            type="submit"
            disabled={form.formState.isSubmitting}
            icon={<Save className="h-4 w-4" />}
          >
            {form.formState.isSubmitting
              ? en.common.saving
              : user
                ? en.common.save
                : en.users.newUser}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
