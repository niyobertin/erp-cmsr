import { zodResolver } from '@hookform/resolvers/zod';
import clsx from 'clsx';
import { History, Lock, Save } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import {
  ADMIN_ROLE_NAME,
  ApiClientError,
  PERMISSIONS,
  createRoleSchema,
  type CreateRoleInput,
  type PermissionCode,
  type PermissionDto,
  type RoleDto,
} from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useSaveRole } from './api.js';
import { AREA_ICONS } from './areaIcons.js';
import { roleLook } from './roleIcons.js';

type Props = {
  role: RoleDto | null; // null = new role
  permissions: PermissionDto[];
  onSaved: (role: RoleDto) => void;
  onCancel: () => void;
};

/** Area list on the left (jumps to the area) and a grid of area cards with checkboxes. */
function PermissionMatrix({
  permissions,
  value,
  onChange,
  disabled,
}: {
  permissions: PermissionDto[];
  value: string[];
  onChange: (next: PermissionCode[]) => void;
  disabled: boolean;
}) {
  const groups = useMemo(() => {
    const byArea = new Map<string, PermissionDto[]>();
    for (const permission of permissions)
      byArea.set(permission.area, [...(byArea.get(permission.area) ?? []), permission]);
    return [...byArea.entries()];
  }, [permissions]);
  const [activeArea, setActiveArea] = useState(groups[0]?.[0] ?? '');
  const cardRefs = useRef(new Map<string, HTMLFieldSetElement>());
  const selected = new Set(value);

  const toggle = (code: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(code);
    else next.delete(code);
    onChange([...next].sort() as PermissionCode[]);
  };

  const jumpTo = (area: string) => {
    setActiveArea(area);
    const card = cardRefs.current.get(area);
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
      <nav
        aria-label={en.roles.matrix}
        className="hidden h-fit rounded-xl border border-slate-200 bg-slate-50/60 p-1.5 lg:block"
      >
        {groups.map(([area, items]) => {
          const Icon = AREA_ICONS[area] ?? Lock;
          const count = items.filter((item) => selected.has(item.code)).length;
          return (
            <button
              key={area}
              type="button"
              onClick={() => jumpTo(area)}
              className={clsx(
                'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition',
                activeArea === area
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-700 hover:bg-white',
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              <span className="flex-1">{en.roles.areas[area] ?? area}</span>
              {count > 0 && (
                <span className="rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="grid content-start gap-4 sm:grid-cols-2">
        {groups.map(([area, items]) => {
          const Icon = AREA_ICONS[area] ?? Lock;
          return (
            <fieldset
              key={area}
              ref={(node) => {
                if (node) cardRefs.current.set(area, node);
              }}
              onFocus={() => setActiveArea(area)}
              className={clsx(
                'rounded-xl border bg-white p-4 transition',
                activeArea === area ? 'border-brand-200 ring-4 ring-brand-50' : 'border-slate-200',
              )}
            >
              <legend className="sr-only">{en.roles.areas[area] ?? area}</legend>
              <p className="mb-3 flex items-center gap-2.5 text-[14px] font-semibold text-slate-900">
                <Icon className="h-5 w-5 text-slate-600" aria-hidden />
                {en.roles.areas[area] ?? area}
              </p>
              <div className="space-y-2.5">
                {items.map((permission) => (
                  <label
                    key={permission.code}
                    className={clsx(
                      'flex items-center gap-3 text-sm',
                      disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-[18px] w-[18px] shrink-0 rounded border-slate-300 accent-brand-600"
                      checked={selected.has(permission.code)}
                      disabled={disabled}
                      onChange={(event) => toggle(permission.code, event.target.checked)}
                    />
                    <span className="flex-1 text-slate-700">{permission.description}</span>
                    <code className="hidden rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-500 xl:inline">
                      {permission.code}
                    </code>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}

export function RoleEditor({ role, permissions, onSaved, onCancel }: Props) {
  const save = useSaveRole();
  const [error, setError] = useState<string | null>(null);
  const locked = role?.name === ADMIN_ROLE_NAME;
  const nameLocked = Boolean(role?.isSystem);
  const look = roleLook(role?.name ?? '');
  const RoleIcon = look.icon;

  const form = useForm<CreateRoleInput>({
    resolver: zodResolver(createRoleSchema),
    values: {
      name: role?.name ?? '',
      description: role?.description ?? '',
      permissions: (role?.permissions ?? []) as PermissionCode[],
    },
  });
  const granted = form.watch('permissions').length;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const payload = nameLocked
        ? { description: values.description, permissions: values.permissions }
        : values;
      onSaved(await save.mutateAsync({ id: role?.id, values: payload }));
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate className="space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <RoleIcon className={clsx('h-7 w-7', look.className)} aria-hidden />
            <h2 className="text-xl font-bold text-slate-900">
              {role ? role.name : en.roles.newRole}
            </h2>
            <Badge>{role ? en.roles.selected : en.roles.newBadge}</Badge>
          </div>
          {role && (
            <Can permission={PERMISSIONS.AUDIT_VIEW}>
              <Link
                to={`/audit-logs?entity=Role&entityId=${role.id}`}
                className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-brand-600 hover:bg-brand-50"
              >
                <History className="h-4 w-4" aria-hidden /> {en.roles.auditTrail}
              </Link>
            </Can>
          )}
        </div>

        {locked && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            <Lock className="h-4 w-4" aria-hidden /> {en.roles.adminLocked}
          </p>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-slate-800">
              {en.roles.name} {!nameLocked && <span className="text-red-500">*</span>}
            </span>
            <input
              className="field-input"
              disabled={nameLocked}
              title={nameLocked ? en.roles.systemNameLocked : undefined}
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <span className="mt-1 block text-xs text-red-600">
                {form.formState.errors.name.message}
              </span>
            )}
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-slate-800">
              {en.roles.description}
            </span>
            <input className="field-input" disabled={locked} {...form.register('description')} />
          </label>
        </div>

        <div>
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="text-base font-semibold text-slate-900">{en.roles.matrix}</h3>
            <span className="text-sm text-slate-500">
              {en.roles.granted(granted, permissions.length)}
            </span>
          </div>
          <Controller
            control={form.control}
            name="permissions"
            render={({ field }) => (
              <PermissionMatrix
                permissions={permissions}
                value={field.value}
                onChange={field.onChange}
                disabled={locked}
              />
            )}
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">
          <Button variant="secondary" onClick={onCancel}>
            {en.common.cancel}
          </Button>
          {!locked && (
            <Button
              type="submit"
              disabled={form.formState.isSubmitting}
              icon={<Save className="h-4 w-4" />}
            >
              {form.formState.isSubmitting
                ? en.common.saving
                : role
                  ? en.common.save
                  : en.common.create}
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
