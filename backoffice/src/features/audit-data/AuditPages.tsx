import clsx from 'clsx';
import { Database, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AUDITOR_PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { Pager } from '../inventory/parts.js';
import { useAuditOverview, useAuditTableRows, useAuditTables } from '../backups/api.js';

const t = en.auditorViews;
const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-base font-semibold text-slate-900">{title}</h2>
      {children}
    </Card>
  );
}

/** Settings › Audit overview (CMSR-82, CIS 7.26): how the system is configured, read-only. */
export function AuditOverviewPage() {
  const overview = useAuditOverview();
  const data = overview.data;
  return (
    <Can permission={AUDITOR_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<ShieldCheck className="h-8 w-8" />} title={t.overview.title} description={t.overview.intro} />
        {overview.isLoading && <LoadingState />}
        {overview.isError && <ErrorState message={overview.error.message} onRetry={() => void overview.refetch()} />}
        {data && (
          <>
            <Section title={t.overview.company}>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div>{data.company.tradeName} · TIN {data.company.tin}</div>
                <div>{data.company.legalName}</div>
                <div>{t.overview.version}: {data.version.cis} {data.version.software}</div>
                <div>{data.company.currency}{data.company.vatRegistered ? ' · VAT' : ''}</div>
              </dl>
            </Section>
            <Section title={t.overview.settings}>
              <table className="w-full text-left text-sm">
                <tbody>
                  {data.settings.map((row) => (
                    <tr key={row.key} className="border-b border-slate-100 last:border-0">
                      <th scope="row" className="w-1/2 px-3 py-2 font-medium text-slate-700">{row.key}</th>
                      <td className="px-3 py-2 font-mono text-xs">{show(row.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title={t.overview.taxRates}>
              <p className="text-sm text-slate-800">{data.taxRates.map((rate) => `${rate.code} ${rate.name} ${Number(rate.rate)}%`).join(' · ')}</p>
            </Section>
            <Section title={t.overview.branches}>
              <ul className="space-y-1 text-sm">
                {data.branches.map((branch) => (
                  <li key={branch.id}>{branch.bhfId} · {branch.name}{branch.isHq ? ' (HQ)' : ''}{branch.active ? '' : ' · inactive'}</li>
                ))}
              </ul>
            </Section>
            <Section title={t.overview.devices}>
              <ul className="space-y-1 text-sm">
                {data.devices.map((device) => (
                  <li key={device.id}>
                    {device.branchName} · {device.deviceSerial} · {device.sdcId ?? '—'} · MRC {device.mrcNo ?? '—'} · {device.environment} ·{' '}
                    <Badge tone={device.initialized ? 'green' : 'amber'}>{device.initialized ? t.overview.initialized : t.overview.notInitialized}</Badge>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title={t.overview.roles}>
              <ul className="space-y-2 text-sm">
                {data.roles.map((role) => (
                  <li key={role.name}>
                    <strong>{role.name}</strong> · {t.overview.users(role.users)}
                    <span className="block text-xs text-slate-500">{role.permissions.join(', ')}</span>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title={t.overview.journal}>
              <p className="text-sm">{t.overview.journalLine(data.journal.entries, data.journal.devices)}</p>
            </Section>
            <Section title={t.overview.backups}>
              <p className="text-sm">{en.backups.last.backup}: {t.overview.backupLine(data.backups.lastBackupAt, data.backups.lastBackupOk)}</p>
              <p className="text-sm">{en.backups.last.restore}: {t.overview.backupLine(data.backups.lastRestoreTestAt, data.backups.lastRestoreTestOk)}</p>
            </Section>
          </>
        )}
      </div>
    </Can>
  );
}

/** Settings › Data tables (CMSR-82): browse the company's records, secrets hidden. */
export function AuditTablesPage() {
  const tables = useAuditTables();
  const [name, setName] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const rows = useAuditTableRows(name, page);
  return (
    <Can permission={AUDITOR_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Database className="h-8 w-8" />} title={t.tables.title} description={t.tables.intro} />
        <Card className="space-y-4 p-4">
          {tables.isLoading && <LoadingState />}
          {tables.isError && <ErrorState message={tables.error.message} />}
          {tables.data && (
            <label className="block text-sm font-semibold text-slate-800">
              {t.tables.pick}
              <select
                className="field-input mt-1 w-72"
                value={name ?? ''}
                onChange={(event) => {
                  setName(event.target.value || null);
                  setPage(1);
                }}
              >
                <option value="">—</option>
                {tables.data.map((table) => (
                  <option key={table.name} value={table.name}>
                    {table.name} ({table.rows})
                  </option>
                ))}
              </select>
            </label>
          )}
          {rows.isLoading && name && <LoadingState />}
          {rows.isError && <ErrorState message={rows.error.message} />}
          {rows.data && (
            <>
              <p className="text-xs text-slate-500">
                {t.tables.rows(rows.data.total)}
                {rows.data.masked.length > 0 ? ` · ${t.tables.masked(rows.data.masked)}` : ''}
              </p>
              {rows.data.rows.length === 0 && <EmptyState message={t.tables.empty} />}
              {rows.data.rows.length > 0 && (
                <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-max text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 font-semibold text-slate-700">
                      <tr>
                        {rows.data.columns.map((column) => (
                          <th key={column} scope="col" className={clsx('px-3 py-2', rows.data.masked.includes(column) && 'text-slate-400')}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.rows.map((row, index) => (
                        <tr key={index} className="border-t border-slate-100">
                          {rows.data.columns.map((column) => (
                            <td key={column} className="max-w-xs truncate px-3 py-1.5 font-mono" title={String(row[column] ?? '')}>
                              {row[column] === null ? '' : String(row[column])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pager page={page} pageSize={rows.data.pageSize} total={rows.data.total} onPage={setPage} />
            </>
          )}
        </Card>
      </div>
    </Can>
  );
}
