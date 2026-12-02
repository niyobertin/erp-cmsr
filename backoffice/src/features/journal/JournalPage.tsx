import clsx from 'clsx';
import { BookLock, ChevronLeft, ChevronRight, Download, Eye, ShieldCheck, ShieldX } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { JOURNAL_LABELS, JOURNAL_PERMISSIONS, type JournalLabel, type JournalVerifyDto } from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Detail } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadJournalZip, useJournal, useJournalDevices, useJournalEntry, useVerifyJournal } from './api.js';

const t = en.journal;
const PAGE_SIZE = 25;
const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(iso));

/** Reports › Electronic journal (CMSR-81): every printed slip as stored, hash-chained per device. */
export function JournalPage() {
  const [deviceId, setDeviceId] = useState('');
  const [label, setLabel] = useState<'' | JournalLabel>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [verified, setVerified] = useState<JournalVerifyDto | null>(null);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const devices = useJournalDevices();
  const verify = useVerifyJournal();

  useEffect(() => setPage(1), [deviceId, label, from, to]);
  useEffect(() => setVerified(null), [deviceId]);
  useEffect(() => {
    if (!deviceId && devices.data?.data.length === 1) setDeviceId(devices.data.data[0]!.id);
  }, [deviceId, devices.data]);

  const journal = useJournal({ deviceId: deviceId || undefined, label: label || undefined, from: from || undefined, to: to || undefined, page, pageSize: PAGE_SIZE });
  const total = journal.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);

  const runVerify = async () => {
    if (!deviceId) return;
    try {
      setVerified(await verify.mutateAsync(deviceId));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };
  const runExport = async () => {
    setExporting(true);
    try {
      await downloadJournalZip({ deviceId: deviceId || undefined, from: from || undefined, to: to || undefined });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Can permission={JOURNAL_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<BookLock className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                size="lg"
                variant="secondary"
                icon={<ShieldCheck className="h-5 w-5" />}
                disabled={!deviceId || verify.isPending}
                title={deviceId ? undefined : t.pickDevice}
                onClick={() => void runVerify()}
              >
                {verify.isPending ? t.verifying : t.verify}
              </Button>
              <Button size="lg" icon={<Download className="h-5 w-5" />} disabled={exporting} onClick={() => void runExport()}>
                {exporting ? t.exporting : t.export}
              </Button>
            </div>
          }
        />

        {verified && (
          <div
            role="status"
            className={clsx('flex items-start gap-3 rounded-xl px-4 py-3 text-sm', verified.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800')}
          >
            {verified.ok ? <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <ShieldX className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
            <span>{verified.ok ? t.verifyOk(verified.checked) : t.verifyBroken(verified.firstBrokenId ?? '?', verified.checked)}</span>
            {!verified.ok && verified.firstBrokenId && (
              <button type="button" className="ml-auto font-semibold underline" onClick={() => setOpenId(verified.firstBrokenId)}>
                {t.openBroken}
              </button>
            )}
          </div>
        )}

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <SearchSelect
              className="w-64"
              aria-label={t.device}
              value={deviceId}
              onChange={setDeviceId}
              options={[
                { value: '', label: t.allDevices },
                ...(devices.data?.data ?? []).map((device) => ({ value: device.id, label: `${device.deviceSerial} · ${device.branchName} (${device.bhfId})` })),
              ]}
            />
            <SearchSelect
              className="w-44"
              aria-label={t.label}
              value={label}
              onChange={(next) => setLabel(next as '' | JournalLabel)}
              options={[{ value: '', label: t.allLabels }, ...JOURNAL_LABELS.map((value) => ({ value, label: `${value} · ${t.labels[value]}` }))]}
            />
            <label className="text-sm text-slate-600">
              <span className="mb-1 block text-xs font-medium">{t.from}</span>
              <input type="date" className="field-input" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="text-sm text-slate-600">
              <span className="mb-1 block text-xs font-medium">{t.to}</span>
              <input type="date" className="field-input" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
            </label>
          </div>
          <div className="p-2">
            {journal.isLoading && <LoadingState />}
            {journal.isError && <ErrorState message={journal.error.message} onRetry={() => void journal.refetch()} />}
            {journal.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {journal.data && journal.data.data.length > 0 && (
              <div className={clsx('overflow-x-auto transition-opacity', journal.isPlaceholderData && 'opacity-60')}>
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">#</th>
                      <th className="px-4 py-3">{t.columns.date}</th>
                      <th className="px-4 py-3">{t.columns.label}</th>
                      <th className="px-4 py-3">{t.columns.device}</th>
                      <th className="px-4 py-3">{t.columns.content}</th>
                      <th className="px-4 py-3">{t.columns.hash}</th>
                      <th className="rounded-r-lg px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {journal.data.data.map((row) => (
                      <tr key={row.id} className={clsx('border-b border-slate-100 last:border-0', verified && !verified.ok && verified.firstBrokenId === row.id && 'bg-red-50')}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">{row.id}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDateTime(row.createdAt)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={row.label === 'NS' ? 'green' : row.label.startsWith('N') ? 'amber' : 'slate'}>{row.label}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{row.deviceSerial}</td>
                        <td className="max-w-[320px] truncate px-4 py-3 text-slate-700" title={row.preview}>
                          {row.preview}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500" title={row.hash}>
                          {row.hash.slice(0, 12)}…
                        </td>
                        <td className="px-4 py-3 text-right">
                          <IconAction label={t.open(row.id)} onClick={() => setOpenId(row.id)}>
                            <Eye className="h-4 w-4" />
                          </IconAction>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {total > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{t.page(first, last, total)}</span>
              <span className="flex gap-1.5">
                <IconAction label={t.previous} disabled={page === 1} onClick={() => setPage((value) => value - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </IconAction>
                <IconAction label={t.next} disabled={last >= total} onClick={() => setPage((value) => value + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </IconAction>
              </span>
            </div>
          )}
        </Card>
        <EntryDrawer id={openId} onClose={() => setOpenId(null)} />
      </div>
    </Can>
  );
}

function EntryDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const entry = useJournalEntry(id);
  const row = entry.data;
  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={row ? t.entryTitle(row.id, row.label) : t.title} className="max-w-xl">
      <div className="space-y-5 p-5">
        {entry.isLoading && <LoadingState />}
        {entry.isError && <ErrorState message={entry.error.message} />}
        {row && (
          <>
            <dl className="grid grid-cols-2 gap-4">
              <Detail label={t.columns.date} value={formatDateTime(row.createdAt)} />
              <Detail label={t.columns.device} value={row.deviceSerial} mono />
              <Detail label={t.prevHash} value={<span title={row.prevHash}>{row.prevHash}</span>} mono />
              <Detail label={t.columns.hash} value={<span title={row.hash}>{row.hash}</span>} mono />
            </dl>
            <p className="text-xs text-slate-500">{t.exactNote}</p>
            <div className="flex justify-center rounded-xl bg-slate-100 p-4">
              <ReceiptPreview text={row.text} width={row.text.split('\n').some((line) => line.length > 40) ? 48 : 40} className="shadow-sm" />
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}

function IconAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
