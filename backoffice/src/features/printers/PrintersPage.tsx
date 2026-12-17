import { CheckCircle2, Pencil, Plus, Power, PowerOff, Printer, Send, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import {
  ApiClientError,
  PERMISSIONS,
  PRINTER_READ_PERMISSIONS,
  createPrinterSchema,
  type PrinterDto,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { usePrinters, useCreatePrinter, useSetPrinterActive, useTestPrinter, useUpdatePrinter } from './api.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';

const t = en.printers;

type FormValues = { name: string; host: string; port: string; width: '58' | '80'; isDefault: boolean };

const resolver: Resolver<FormValues> = (values) => {
  const result = createPrinterSchema.safeParse({ ...values, port: Number(values.port), width: Number(values.width) });
  if (result.success) return { values, errors: {} };
  const errors: FieldErrors<FormValues> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof FormValues;
    errors[key] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors };
};

const errorText = (caught: unknown) =>
  caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error;

/** Settings › Printers (CMSR-61): the network printers of the active branch. */
export function PrintersPage() {
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<{ printer: PrinterDto | null; seq: number } | null>(null);
  const printers = usePrinters(showInactive);
  const setActive = useSetPrinterActive();
  const test = useTestPrinter();
  const toast = useToast();

  const open = (printer: PrinterDto | null) => setEditing({ printer, seq: (editing?.seq ?? 0) + 1 });

  const toggleActive = async (printer: PrinterDto) => {
    try {
      const saved = await setActive.mutateAsync({ id: printer.id, active: !printer.active });
      toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  const sendTest = async (printer: PrinterDto) => {
    try {
      const result = await test.mutateAsync(printer.id);
      toast.success(t.testSent(printer.name, result.bytes));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={PRINTER_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Printer className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canManage && (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => open(null)}>
                {t.add}
              </Button>
            )
          }
        />
        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
            <p className="max-w-2xl text-sm text-slate-500">{t.hint}</p>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
              {t.showInactive}
            </label>
          </div>
          <div className="p-3">
            {printers.isLoading && <LoadingState />}
            {printers.isError && <ErrorState onRetry={() => void printers.refetch()} />}
            {printers.data?.length === 0 && <EmptyState message={t.empty} />}
            {printers.data && printers.data.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {printers.data.map((printer) => (
                  <PrinterRow
                    key={printer.id}
                    printer={printer}
                    canManage={canManage}
                    testing={test.isPending && test.variables === printer.id}
                    toggling={setActive.isPending && setActive.variables?.id === printer.id}
                    onEdit={() => open(printer)}
                    onToggle={() => void toggleActive(printer)}
                    onTest={() => void sendTest(printer)}
                  />
                ))}
              </ul>
            )}
          </div>
        </Card>

        {editing && (
          <PrinterDrawer
            key={editing.seq}
            open
            printer={editing.printer}
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </Can>
  );
}

function PrinterRow({
  printer,
  canManage,
  testing,
  toggling,
  onEdit,
  onToggle,
  onTest,
}: {
  printer: PrinterDto;
  canManage: boolean;
  testing: boolean;
  toggling: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onTest: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-2 py-3">
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-500" aria-hidden>
        <Printer className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
          {printer.name}
          {printer.isDefault && (
            <Badge tone="green">
              <Star className="mr-1 h-3 w-3" aria-hidden /> {t.default}
            </Badge>
          )}
          {!printer.active && <Badge tone="slate">{en.common.inactive}</Badge>}
        </p>
        <p className="mt-0.5 font-mono text-xs text-slate-500">
          {printer.host}:{printer.port} · {t.width(printer.width)}
        </p>
      </div>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<Send className="h-4 w-4" />} disabled={testing || !printer.active} onClick={onTest}>
            {testing ? t.testing : t.test}
          </Button>
          <Button variant="secondary" size="sm" icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
            {t.edit}
          </Button>
          <Button
            variant={printer.active ? 'danger' : 'secondary'}
            size="sm"
            icon={printer.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
            disabled={toggling}
            onClick={onToggle}
          >
            {printer.active ? t.deactivate : t.activate}
          </Button>
        </div>
      )}
    </li>
  );
}

function PrinterDrawer({ open, printer, onClose }: { open: boolean; printer: PrinterDto | null; onClose: () => void }) {
  const form = useForm<FormValues>({
    resolver,
    defaultValues: {
      name: printer?.name ?? '',
      host: printer?.host ?? '',
      port: String(printer?.port ?? 9100),
      width: String(printer?.width ?? 80) as '58' | '80',
      isDefault: printer?.isDefault ?? false,
    },
  });
  const create = useCreatePrinter();
  const update = useUpdatePrinter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const toast = useToast();
  const pending = create.isPending || update.isPending;

  const submit = async (values: FormValues) => {
    setServerError(null);
    const input = { name: values.name, host: values.host, port: Number(values.port), width: Number(values.width) as 58 | 80, isDefault: values.isDefault };
    try {
      if (printer) {
        await update.mutateAsync({ id: printer.id, ...input });
        toast.success(t.saved(input.name));
        onClose();
      } else {
        const created = await create.mutateAsync(input);
        setSaved(created.name);
        toast.success(t.created(created.name));
        onClose();
      }
    } catch (caught) {
      setServerError(errorText(caught));
      if (caught instanceof ApiClientError && caught.code === 'PRINTER_NAME_TAKEN') {
        form.setError('name', { type: 'server', message: caught.message });
      }
    }
  };

  // Saving edits closes the drawer; the form is shared with create, so validation is the shared schema.
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void form.handleSubmit(submit)(event);
  };

  return (
    <Drawer open={open} onClose={onClose} title={printer ? t.editTitle : t.add}>
      <form onSubmit={onSubmit} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          {saved && (
            <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> {t.created(saved)}
            </p>
          )}
          <Field label={t.name} required error={form.formState.errors.name?.message} hint={t.nameHint}>
            <input className="field-input" maxLength={60} autoFocus {...form.register('name')} />
          </Field>
          <Field label={t.host} required error={form.formState.errors.host?.message} hint={t.hostHint}>
            <input className="field-input font-mono" maxLength={255} placeholder="192.168.1.50" {...form.register('host')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.port} required error={form.formState.errors.port?.message} hint={t.portHint}>
              <input className="field-input font-mono" inputMode="numeric" {...form.register('port')} />
            </Field>
            <Field label={t.paper} error={form.formState.errors.width?.message}>
              <SearchSelect value={String(form.watch('width'))} onChange={(next) => form.setValue('width', next as FormValues['width'], { shouldDirty: true })} options={[{ value: '80', label: t.width(80) }, { value: '58', label: t.width(58) }]} />
            </Field>
          </div>
          <label className="flex items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5" {...form.register('isDefault')} />
            <span>
              <span className="block font-semibold text-slate-900">{t.setDefault}</span>
              <span className="text-xs text-slate-500">{t.setDefaultHint}</span>
            </span>
          </label>
          {serverError && <ErrorState message={serverError} />}
        </div>
        <div className="drawer-footer flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? en.common.saving : printer ? en.common.save : t.add}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
