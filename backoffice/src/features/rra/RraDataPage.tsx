import { Database, DownloadCloud, ListTree, RefreshCw, Tags } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, CODE_CLASS_LABELS, PERMISSIONS, type ItemClassDto, type RestoreItemsResultDto, type SyncKind, type SyncStateDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { ItemClassPicker } from '../../components/rra/ItemClassPicker.js';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useRestoreItemsFromRra } from '../items/api.js';
import { en } from '../../i18n/en.js';
import { useCodeClasses, useRraCodes, useSyncNow, useSyncStates } from './api.js';

const t = en.rra.data;
const kindLabel = (kind: SyncKind) => (kind === 'codes' ? t.codes : t.itemClasses);

/** Settings > RRA data (CMSR-25 / CMSR-26): sync status, "Sync now", and a browser for the lists. */
export function RraDataPage() {
  const states = useSyncStates();
  const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  return (
    <Can permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW]} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Database className="h-8 w-8" />} title={t.title} description={t.intro} />
        {!canManage && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}

        {states.isLoading && <LoadingState />}
        {states.isError && <ErrorState onRetry={() => void states.refetch()} />}
        {states.data && (
          <div className="grid gap-4 lg:grid-cols-2">
            {states.data.map((state) => (
              <SyncCard key={state.kind} state={state} canManage={canManage} />
            ))}
          </div>
        )}

        {canManage && <RestoreItemsCard />}

        <div className="grid gap-6 2xl:grid-cols-2">
          <CodeBrowser />
          <Card className="p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <ListTree className="h-4 w-4 text-brand-600" aria-hidden /> {t.search}
            </h2>
            <p className="mb-4 mt-1 text-sm text-slate-500">{t.searchIntro}</p>
            <ItemClassPreview />
          </Card>
        </div>
      </div>
    </Can>
  );
}

function SyncCard({ state, canManage }: { state: SyncStateDto; canManage: boolean }) {
  const sync = useSyncNow();
  const toast = useToast();
  const label = kindLabel(state.kind);
  const run = async () => {
    try {
      const result = await sync.mutateAsync(state.kind);
      toast.success(result.resultCd === '001' ? t.noNews(label) : t.synced(label, result.upserted));
    } catch (caught) {
      toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  };
  const failed = state.lastResultCd && !['000', '001'].includes(state.lastResultCd);
  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Tags className="h-4 w-4 text-brand-600" aria-hidden /> {label}
        </h2>
        <p className="text-sm text-slate-500">{t.schedule[state.kind]}</p>
        <p className="text-sm text-slate-700">
          {t.lastSync}: <span className="font-medium">{state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString() : t.never}</span>
        </p>
        {state.lastResultCd && (
          <p className="flex items-center gap-2 text-sm">
            <Badge tone={failed ? 'amber' : 'green'}>
              {t.lastResult} {state.lastResultCd}
            </Badge>
            <span className="truncate text-slate-600">{state.lastResultMsg}</span>
          </p>
        )}
      </div>
      {canManage && (
        <Button variant="secondary" icon={<RefreshCw className={sync.isPending ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden />} disabled={sync.isPending} onClick={() => void run()}>
          {sync.isPending ? t.syncing : t.syncNow}
        </Button>
      )}
    </Card>
  );
}

/** Settings > RRA data > "Restore items from RRA" (CMSR-35, RRA #64): confirm, run, show the summary. */
function RestoreItemsCard() {
  const r = t.restore;
  const restore = useRestoreItemsFromRra();
  const confirm = useConfirm();
  const toast = useToast();
  const [summary, setSummary] = useState<RestoreItemsResultDto | null>(null);
  const run = async () => {
    const ok = await confirm({ title: r.confirmTitle, message: r.confirmText, confirmLabel: r.confirmButton, danger: false });
    if (!ok) return;
    try {
      setSummary(await restore.mutateAsync());
    } catch (caught) {
      toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  };
  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <DownloadCloud className="h-4 w-4 text-brand-600" aria-hidden /> {r.title}
        </h2>
        <p className="text-sm text-slate-500">{r.intro}</p>
      </div>
      <Button
        variant="secondary"
        icon={<DownloadCloud className={restore.isPending ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} aria-hidden />}
        disabled={restore.isPending}
        onClick={() => void run()}
      >
        {restore.isPending ? r.running : r.button}
      </Button>
      <Dialog open={summary !== null} onClose={() => setSummary(null)} title={r.summaryTitle} className="max-w-md">
        {summary && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-sm">
              <dt className="text-slate-600">{r.created}</dt>
              <dd className="text-right font-semibold">{summary.created}</dd>
              <dt className="text-slate-600">{r.updated}</dt>
              <dd className="text-right font-semibold">{summary.updated}</dd>
              <dt className="text-slate-600">{r.reclassified}</dt>
              <dd className="text-right font-semibold">{summary.reclassified}</dd>
              <dt className="text-slate-600">{r.skipped}</dt>
              <dd className="text-right font-semibold">{summary.skipped.length}</dd>
            </dl>
            {summary.skipped.length > 0 && (
              <ul className="max-h-40 space-y-1 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                {summary.skipped.map((row, index) => (
                  <li key={`${row.itemCd ?? 'row'}-${index}`}>
                    <span className="font-mono font-semibold">{row.itemCd ?? '—'}</span>: {row.reason}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-end">
              <Button onClick={() => setSummary(null)}>{r.close}</Button>
            </div>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

function CodeBrowser() {
  const classes = useCodeClasses();
  const [selected, setSelected] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const current = selected || classes.data?.[0]?.cls || '';
  const codes = useRraCodes(current, showInactive);
  const className = (cls: string, name: string) => CODE_CLASS_LABELS[cls as keyof typeof CODE_CLASS_LABELS] ?? name;

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 px-6 py-4">
        <h2 className="text-base font-semibold text-slate-900">{t.classes}</h2>
        <p className="mt-1 text-sm text-slate-500">{t.classesIntro}</p>
      </div>
      {classes.isLoading && <LoadingState />}
      {classes.isError && (
        <div className="p-4">
          <ErrorState onRetry={() => void classes.refetch()} />
        </div>
      )}
      {classes.data?.length === 0 && <EmptyState message={t.noClasses} />}
      {classes.data && classes.data.length > 0 && (
        <div className="grid md:grid-cols-[220px_1fr]">
          <ul className="max-h-[420px] overflow-auto border-b border-slate-100 p-2 md:border-b-0 md:border-r" aria-label={t.classes}>
            {classes.data.map((row) => (
              <li key={row.cls}>
                <button
                  type="button"
                  onClick={() => setSelected(row.cls)}
                  aria-current={row.cls === current || undefined}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${row.cls === current ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-700 hover:bg-slate-50'}`}
                >
                  <span className="font-mono text-xs">{row.cls}</span>
                  <span className="flex-1 truncate">{className(row.cls, row.name)}</span>
                  <span className="text-xs text-slate-400">{row.codeCount}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 p-2">
            <label className="flex items-center gap-2 px-2 py-2 text-sm text-slate-600">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
              {t.showInactive}
            </label>
            {codes.isLoading && <LoadingState />}
            {codes.isError && <ErrorState onRetry={() => void codes.refetch()} />}
            {codes.data?.length === 0 && <EmptyState message={t.noCodes} />}
            {codes.data && codes.data.length > 0 && (
              <div className="max-h-[380px] overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-white">
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-3 py-2">{t.columns.cd}</th>
                      <th className="px-3 py-2">{t.columns.name}</th>
                      <th className="px-3 py-2">{t.columns.value}</th>
                      <th className="rounded-r-lg px-3 py-2 text-center">{t.columns.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {codes.data.map((code) => (
                      <tr key={code.cd} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-900">{code.cd}</td>
                        <td className="px-3 py-2 text-slate-700">{code.name}</td>
                        <td className="px-3 py-2 text-slate-500">{code.userDfnCd1 ?? '—'}</td>
                        <td className="px-3 py-2 text-center">
                          <Badge tone={code.active ? 'green' : 'slate'}>{code.active ? en.common.active : en.common.inactive}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function ItemClassPreview() {
  const [value, setValue] = useState<ItemClassDto | null>(null);
  return (
    <div className="space-y-3">
      <ItemClassPicker value={value} onChange={setValue} aria-label={t.search} />
      {value && (
        <dl className="grid grid-cols-[120px_1fr] gap-y-1 rounded-xl bg-slate-50 p-4 text-sm">
          <dt className="text-slate-500">{t.columns.cd}</dt>
          <dd className="font-mono">{value.code}</dd>
          <dt className="text-slate-500">{t.columns.name}</dt>
          <dd>{value.name}</dd>
          <dt className="text-slate-500">{CODE_CLASS_LABELS['04']}</dt>
          <dd>
            {value.taxTyCd ?? '—'} · {en.rra.itemClassPicker.level(value.level)}
          </dd>
        </dl>
      )}
    </div>
  );
}
