import { ChevronDown, ChevronRight, Download, Hourglass } from 'lucide-react';
import { Fragment, useState } from 'react';
import { AGEING_BUCKETS, AGEING_LABELS, FINANCE_READ_PERMISSIONS, toKigaliIsoDate, type AgeingBucket } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadAgeing, useAgeing } from './api.js';
import { money } from './ChartOfAccountsPage.js';

const t = en.finance.ageing;
const TONES: Record<AgeingBucket, 'green' | 'blue' | 'amber' | 'red' | 'slate'> = { current: 'green', d0_30: 'blue', d31_60: 'amber', d61_90: 'red', d90plus: 'red' };

/** Accounting › Receivables / Payables ageing (CMSR-72): open credit documents by days past due, checked against the ledger. */
export function AgeingPage({ kind }: { kind: 'AR' | 'AP' }) {
  const [asOf, setAsOf] = useState(() => toKigaliIsoDate(new Date()));
  const [openParty, setOpenParty] = useState<string | null>(null);
  const report = useAgeing(kind, asOf);
  const toast = useToast();
  const data = report.data;
  const exportAs = async (format: 'csv' | 'xls' | 'pdf') => {
    try {
      await downloadAgeing(kind, asOf, format);
    } catch (caught) {
      toast.error(t.exportError(caught instanceof Error ? caught.message : en.common.error));
    }
  };

  return (
    <Can permission={FINANCE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Hourglass className="h-8 w-8" />}
          title={kind === 'AR' ? t.titleAr : t.titleAp}
          description={kind === 'AR' ? t.introAr : t.introAp}
          actions={
            <>
              {(['csv', 'xls', 'pdf'] as const).map((format) => (
                <Button key={format} variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => void exportAs(format)}>
                  {t[format]}
                </Button>
              ))}
            </>
          }
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <Field label={t.asOf}>
              <input type="date" className="field-input" value={asOf} onChange={(event) => setAsOf(event.target.value || toKigaliIsoDate(new Date()))} />
            </Field>
          </div>
          <div className="p-2">
            {report.isLoading && <LoadingState />}
            {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
            {data && data.parties.length === 0 && <EmptyState message={t.empty} />}
            {data && data.parties.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.party[kind]}</th>
                      {AGEING_BUCKETS.map((key) => (
                        <th key={key} className="px-3 py-3 text-right">{AGEING_LABELS[key]}</th>
                      ))}
                      <th className="px-3 py-3 text-right">{t.total}</th>
                      <th className="rounded-r-lg px-3 py-3 text-right">{t.credit}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.parties.map((party) => {
                      const expanded = openParty === party.partyId;
                      return (
                        <Fragment key={party.partyId}>
                          <tr className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => setOpenParty(expanded ? null : party.partyId)}>
                            <td className="px-4 py-3 font-medium">
                              <span className="inline-flex items-center gap-1">
                                {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                {party.name}
                              </span>
                            </td>
                            {AGEING_BUCKETS.map((key) => (
                              <td key={key} className="px-3 py-3 text-right font-mono">{Number(party.buckets[key]) ? money(party.buckets[key]) : <span className="text-slate-300">—</span>}</td>
                            ))}
                            <td className="px-3 py-3 text-right font-mono font-semibold">{money(party.total)}</td>
                            <td className="px-3 py-3 text-right font-mono text-slate-500">{Number(party.credit) ? money(party.credit) : ''}</td>
                          </tr>
                          {expanded &&
                            party.documents.map((doc) => (
                              <tr key={doc.id} className="border-b border-slate-50 bg-slate-50/60 text-xs">
                                <td className="py-2 pl-10 pr-3 font-mono">{doc.reference}</td>
                                <td className="px-3 py-2" colSpan={AGEING_BUCKETS.length - 1}>
                                  {t.due} {doc.dueDate} · {doc.daysPastDue < 0 ? `${-doc.daysPastDue}` : doc.daysPastDue} {t.days.toLowerCase()}
                                </td>
                                <td className="px-3 py-2 text-right"><Badge tone={TONES[doc.bucket]}>{AGEING_LABELS[doc.bucket]}</Badge></td>
                                <td className="px-3 py-2 text-right font-mono">{money(doc.openBalance)}</td>
                                <td />
                              </tr>
                            ))}
                        </Fragment>
                      );
                    })}
                    <tr className="bg-slate-50 font-semibold">
                      <td className="rounded-l-lg px-4 py-3">{t.total}</td>
                      {AGEING_BUCKETS.map((key) => (
                        <td key={key} className="px-3 py-3 text-right font-mono">{money(data.totals[key])}</td>
                      ))}
                      <td className="px-3 py-3 text-right font-mono">{money(data.total)}</td>
                      <td className="rounded-r-lg px-3 py-3 text-right font-mono">{money(data.credits)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {data && (
            <div role="status" className={`m-4 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-3 text-sm ${data.reconciled ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
              <span>{data.reconciled ? t.agrees : t.differs(money(data.difference))}</span>
              <span className="font-mono text-xs">
                {t.ledger(data.ledger.accountCode, data.ledger.accountName)}: {money(data.ledger.balance)} · {t.net}: {money(data.net)}
              </span>
            </div>
          )}
        </Card>
      </div>
    </Can>
  );
}
