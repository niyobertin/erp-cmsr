import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ACCOUNTING_PERMISSIONS, ACCOUNTING_READ_PERMISSIONS, ApiClientError } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAccounts, usePostingRules, useSaveRules } from './api.js';

const t = en.accounting.rules;

/** Accounting › Posting rules (CMSR-71): which account each automatic posting uses. */
export function PostingRulesPage() {
  const canWrite = usePermission(ACCOUNTING_PERMISSIONS);
  const rules = usePostingRules();
  const accounts = useAccounts();
  const save = useSaveRules();
  const toast = useToast();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  useEffect(() => {
    if (rules.data) setChosen(Object.fromEntries(rules.data.map((rule) => [rule.key, rule.accountId])));
  }, [rules.data]);
  const options = (accounts.data ?? []).filter((account) => account.active).map((account) => ({ value: account.id, label: `${account.code} ${account.name}` }));
  const changed = (rules.data ?? []).filter((rule) => chosen[rule.key] && chosen[rule.key] !== rule.accountId);

  const submit = async () => {
    try {
      await save.mutateAsync({ rules: changed.map((rule) => ({ key: rule.key, accountId: chosen[rule.key]! })) });
      toast.success(t.saved);
    } catch (caught) {
      toast.error(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={ACCOUNTING_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<SlidersHorizontal className="h-8 w-8" />} title={t.title} description={t.intro} actions={canWrite && <Button disabled={changed.length === 0 || save.isPending} onClick={() => void submit()}>{save.isPending ? en.common.saving : t.save}</Button>} />
        <Card className="p-2">
          {rules.isLoading && <LoadingState />}
          {rules.isError && <ErrorState message={rules.error.message} onRetry={() => void rules.refetch()} />}
          {rules.data && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <th className="rounded-l-lg px-4 py-3">{t.rule}</th>
                  <th className="rounded-r-lg px-4 py-3">{t.account}</th>
                </tr>
              </thead>
              <tbody>
                {rules.data.map((rule) => (
                  <tr key={rule.key} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2">{rule.label}</td>
                    <td className="w-80 px-4 py-2">
                      <SearchSelect aria-label={rule.label} disabled={!canWrite} value={chosen[rule.key] ?? rule.accountId} onChange={(value) => setChosen((current) => ({ ...current, [rule.key]: value }))} options={options} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </Can>
  );
}
