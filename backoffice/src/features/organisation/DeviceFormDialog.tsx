import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  ApiClientError,
  DEVICE_ENVIRONMENTS,
  createDeviceSchema,
  type CreateDeviceInput,
  type DeviceDto,
} from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useCreateDevice, useUpdateDevice } from './api.js';

export function DeviceFormDialog({
  open,
  branchId,
  device = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  branchId: string;
  /** Set to edit this device instead of adding one. */
  device?: DeviceDto | null;
  onClose: () => void;
  onSaved: (device: DeviceDto) => void;
}) {
  return (
    <Drawer open={open} onClose={onClose} title={device ? en.devices.editDevice : en.devices.newDevice}>
      <DeviceForm
        branchId={branchId}
        device={device}
        onCancel={onClose}
        onSaved={onSaved}
        className="p-5"
        stickyFooter
      />
    </Drawer>
  );
}

/** The device form itself, used in the dialog and in the first-run setup. */
export function DeviceForm({
  branchId,
  device = null,
  onCancel,
  onSaved,
  className,
  stickyFooter = false,
}: {
  branchId: string;
  device?: DeviceDto | null;
  onCancel?: () => void;
  onSaved: (device: DeviceDto) => void;
  className?: string;
  /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
  stickyFooter?: boolean;
}) {
  const create = useCreateDevice(branchId);
  const update = useUpdateDevice(device?.id ?? '', branchId);
  const locked = Boolean(device?.initialized);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CreateDeviceInput>({
    resolver: zodResolver(createDeviceSchema),
    values: device
      ? { deviceSerial: device.deviceSerial, vsdcBaseUrl: device.vsdcBaseUrl, environment: device.environment }
      : { deviceSerial: '', vsdcBaseUrl: 'http://localhost:8089', environment: 'TEST' },
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (raw) => {
    // Already validated by the resolver; parsing again gives the schema's output types.
    const values = createDeviceSchema.parse(raw);
    setError(null);
    try {
      const saved = device ? await update.mutateAsync(values) : await create.mutateAsync(values);
      if (!device) form.reset();
      onSaved(saved);
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className={clsx('space-y-4', className)}>
      {error && <ErrorState message={error} />}
      <Field
        label={en.devices.fields.deviceSerial}
        required
        error={errors.deviceSerial?.message}
        hint={locked ? en.devices.lockedHint : en.devices.fields.deviceSerialHint}
      >
        <input className="field-input font-mono" readOnly={locked} {...form.register('deviceSerial')} />
      </Field>
      <Field
        label={en.devices.fields.vsdcBaseUrl}
        required
        error={errors.vsdcBaseUrl?.message}
        hint={en.devices.fields.vsdcBaseUrlHint}
      >
        <input className="field-input font-mono" type="url" {...form.register('vsdcBaseUrl')} />
      </Field>
      <Field label={en.devices.fields.environment} error={errors.environment?.message}>
        <Controller
          control={form.control}
          name="environment"
          render={({ field }) => (
            <SearchSelect
              disabled={locked}
              value={field.value ?? 'TEST'}
              onChange={field.onChange}
              onBlur={field.onBlur}
              options={DEVICE_ENVIRONMENTS.map((value) => ({
                value,
                label: en.devices.environments[value] ?? value,
              }))}
            />
          )}
        />
      </Field>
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
          {form.formState.isSubmitting ? en.common.saving : device ? en.common.save : en.devices.newDevice}
        </Button>
      </div>
    </form>
  );
}
