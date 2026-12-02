import { Hash, Package, Percent, Printer, Save, SlidersHorizontal, Tag } from 'lucide-react';
import { useState } from 'react';
import {
  ApiClientError,
  PERMISSIONS,
  SETTING_DEFINITIONS,
  type SettingKey,
  type SettingsDto,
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
  StatCard,
} from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useSettings, useTaxRates, useUpdateSetting, useVersion } from './api.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';

export function SystemSettingsPage() {
  const settings = useSettings();
  const taxRates = useTaxRates();
  const version = useVersion();
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const toast = useToast();

  return (
    <Can
      permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader
          icon={<SlidersHorizontal className="h-8 w-8" />}
          title={en.system.title}
          description={en.system.intro}
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            tone="blue"
            icon={<Tag className="h-6 w-6" />}
            value={version.data?.cisName ?? '—'}
            label={en.system.cisName}
          />
          <StatCard
            tone="green"
            icon={<Hash className="h-6 w-6" />}
            value={version.data?.cisVersion ?? '—'}
            label={en.system.version}
          />
          <StatCard
            tone="violet"
            icon={<Package className="h-6 w-6" />}
            value={version.data?.softwareVersion ?? '—'}
            label={en.system.softwareVersion}
          />
          <StatCard
            tone="slate"
            icon={<Printer className="h-6 w-6" />}
            value={settings.data ? en.system.width(settings.data.receiptWidth) : '—'}
            label={en.system.keys.receiptWidth ?? ''}
          />
        </div>
        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        <div className="grid gap-6 2xl:grid-cols-2">
          <Card className="p-6">
            <h2 className="mb-4 text-base font-semibold text-slate-900">{en.system.settings}</h2>
            {settings.isLoading && <LoadingState />}
            {settings.isError && <ErrorState onRetry={() => void settings.refetch()} />}
            {settings.data && (
              <div className="divide-y divide-slate-100">
                {(Object.keys(SETTING_DEFINITIONS) as SettingKey[]).map((key) => (
                  <SettingRow
                    key={key}
                    settingKey={key}
                    current={settings.data[key]}
                    disabled={!canManage}
                    onSaved={toast.success}
                  />
                ))}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Percent className="h-4 w-4 text-brand-600" aria-hidden /> {en.system.taxRates}
              </h2>
              <p className="mt-1 text-sm text-slate-500">{en.system.taxIntro}</p>
            </div>
            <div className="p-2">
              {taxRates.isLoading && <LoadingState />}
              {taxRates.isError && <ErrorState onRetry={() => void taxRates.refetch()} />}
              {taxRates.data?.length === 0 && <EmptyState message={en.system.noTaxRates} />}
              {taxRates.data && taxRates.data.length > 0 && (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{en.system.taxColumns.code}</th>
                      <th className="px-4 py-3">{en.system.taxColumns.name}</th>
                      <th className="px-4 py-3 text-right">{en.system.taxColumns.rate}</th>
                      <th className="px-4 py-3 text-center">{en.system.taxColumns.source}</th>
                      <th className="rounded-r-lg px-4 py-3 text-center">
                        {en.system.taxColumns.status}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {taxRates.data.map((rate) => (
                      <tr key={rate.code} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-brand-50 font-bold text-brand-700">
                            {rate.code}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{rate.name}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                          {rate.rate}%
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={rate.source === 'RRA' ? 'green' : 'amber'}>
                            {en.system.source[rate.source]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={rate.active ? 'green' : 'slate'}>
                            {rate.active ? en.common.active : en.common.inactive}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>
        </div>
      </div>
    </Can>
  );
}

/** One setting: its input, a required reason, and Save. The value is validated with the shared schema. */
function SettingRow<K extends SettingKey>({
  settingKey,
  current,
  disabled,
  onSaved,
}: {
  settingKey: K;
  current: SettingsDto[K];
  disabled: boolean;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateSetting();
  const [draft, setDraft] = useState(current === null ? '' : String(current));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const label = en.system.keys[settingKey] ?? settingKey;
  const changed = draft !== (current === null ? '' : String(current));

  const toValue = (): unknown => {
    if (settingKey === 'receiptWidth') return Number(draft);
    if (settingKey === 'defaultWarehouseId') return draft.trim() || null;
    if (settingKey === 'requireMobileWithoutTin') return draft === 'true';
    return draft;
  };

  const save = async () => {
    setError(null);
    const parsed = SETTING_DEFINITIONS[settingKey].schema.safeParse(toValue());
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? en.common.error);
    if (reason.trim().length < 3) return setError('Give a reason of at least 3 characters');
    try {
      await update.mutateAsync({ key: settingKey, value: parsed.data, reason: reason.trim() });
      setReason('');
      onSaved(en.system.saved(label));
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  };

  return (
    <div className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-2">
      <Field label={label} hint={en.system.hints[settingKey]} error={error ?? undefined}>
        {settingKey === 'receiptWidth' ? (
          <SearchSelect
            value={draft}
            disabled={disabled}
            onChange={setDraft}
            options={[58, 80].map((mm) => ({ value: String(mm), label: en.system.width(mm) }))}
          />
        ) : settingKey === 'requireMobileWithoutTin' ? (
          <SearchSelect
            value={draft}
            disabled={disabled}
            onChange={setDraft}
            options={[
              { value: 'false', label: en.common.no },
              { value: 'true', label: en.common.yes },
            ]}
          />
        ) : (
          <input
            className="field-input"
            value={draft}
            disabled={disabled}
            onChange={(event) => setDraft(event.target.value)}
          />
        )}
      </Field>
      {!disabled && (
        <div className="flex items-end gap-2">
          <Field label={en.system.reason} hint={en.system.reasonHint} className="flex-1">
            <input
              className="field-input"
              value={reason}
              disabled={!changed}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button
            className="mb-[22px]"
            disabled={!changed || update.isPending}
            icon={<Save className="h-4 w-4" />}
            onClick={() => void save()}
          >
            {update.isPending ? en.common.saving : en.system.saveSetting}
          </Button>
        </div>
      )}
    </div>
  );
}
