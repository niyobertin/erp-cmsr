import { DatabaseBackup } from 'lucide-react';
import { ApiClientError, BACKUP_READ_PERMISSIONS, BACKUP_WRITE_PERMISSIONS, type BackupRunDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useBackupStatus, useRunBackup, useRunRestoreTest } from './api.js';

const t = en.backups;
const stamp = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const size = (bytes: number | null) => (bytes === null ? '' : bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
const tone = (status: BackupRunDto['status']) => (status === 'OK' ? 'green' : status === 'FAILED' ? 'red' : 'amber');
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Settings › Backups (CMSR-82): the nightly encrypted backups, the weekly restore test and their history. */
export function BackupsPage() {
  const toast = useToast();
  const canRun = usePermission(BACKUP_WRITE_PERMISSIONS);
  const status = useBackupStatus();
  const backup = useRunBackup();
  const restore = useRunRestoreTest();
  const busy = backup.isPending || restore.isPending;

  const run = async (kind: 'backup' | 'restore') => {
    try {
      const result = await (kind === 'backup' ? backup : restore).mutateAsync();
      if (result.status === 'FAILED') toast.error(result.error ?? en.common.error);
      else toast.success(kind === 'backup' ? t.started : t.restoreDone);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  const summary = (label: string, run: BackupRunDto | null) => (
    <div className="rounded-lg border border-slate-200 p-4">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      {run ? (
        <p className="mt-1 text-sm text-slate-800">
          {stamp(run.startedAt)} <Badge tone={tone(run.status)}>{t.status[run.status]}</Badge>
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-500">{t.last.never}</p>
      )}
    </div>
  );

  return (
    <Can permission={BACKUP_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<DatabaseBackup className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canRun ? (
              <span className="flex gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => void run('restore')}>
                  {restore.isPending ? t.running : t.restoreNow}
                </Button>
                <Button size="lg" disabled={busy} onClick={() => void run('backup')}>
                  {backup.isPending ? t.running : t.runNow}
                </Button>
              </span>
            ) : undefined
          }
        />
        {status.isLoading && <LoadingState />}
        {status.isError && <ErrorState message={status.error.message} onRetry={() => void status.refetch()} />}
        {status.data && (
          <>
            <Card className="space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {summary(t.last.backup, status.data.lastBackup)}
                {summary(t.last.restore, status.data.lastRestoreTest)}
              </div>
              <p className={status.data.offsiteConfigured ? 'text-sm text-emerald-700' : 'text-sm text-amber-700'}>{status.data.offsiteConfigured ? t.offsiteOn : t.offsiteOff}</p>
              <p className="text-xs text-slate-500">{t.retention(status.data.retentionDays)}</p>
            </Card>
            <Card className="overflow-hidden p-2">
              {status.data.runs.length === 0 && <EmptyState message={t.empty} />}
              {status.data.runs.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        {[t.columns.when, t.columns.kind, t.columns.status, t.columns.trigger, t.columns.file, t.columns.size, t.columns.offsite, t.columns.detail].map((label) => (
                          <th key={label} scope="col" className="px-3 py-3">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {status.data.runs.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-2">{stamp(row.startedAt)}</td>
                          <td className="px-3 py-2">{t.kind[row.kind]}</td>
                          <td className="px-3 py-2">
                            <Badge tone={tone(row.status)}>{t.status[row.status]}</Badge>
                          </td>
                          <td className="px-3 py-2">{t.trigger[row.trigger as 'SCHEDULE' | 'MANUAL'] ?? row.trigger}</td>
                          <td className="px-3 py-2 font-mono text-xs">{row.fileName ?? ''}</td>
                          <td className="px-3 py-2">{size(row.sizeBytes)}</td>
                          <td className="px-3 py-2">{row.offsiteStatus ?? ''}</td>
                          <td className="px-3 py-2 text-xs text-slate-600">{row.error ?? (row.detail ? t.detail(row.detail.tables, row.detail.rows) : '')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </Can>
  );
}
