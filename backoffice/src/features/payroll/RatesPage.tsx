import { Percent } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PAYROLL_READ_PERMISSIONS, PAYROLL_WRITE_PERMISSIONS, toKigaliIsoDate, type PayeBandsValue, type StatutoryRateDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { AlertTriangle } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useRates, useSaveRate } from './api.js';
import { errorText } from './RunsPage.js';

const t = en.payroll.rates;
const pct = (rate: number) => `${+(rate * 100).toFixed(3)}%`;
const fmt = (n: number) => n.toLocaleString('en-US');

function describe(rate: StatutoryRateDto): string {
  if (rate.code === 'PAYE_BANDS') {
    const v = rate.value as PayeBandsValue;
    let lower = 0;
    return v.bands.map((b) => { const text = `${fmt(lower)}–${b.upTo === null ? '∞' : fmt(b.upTo)}: ${pct(b.rate)}`; lower = b.upTo ?? lower; return text; }).join('  ·  ');
  }
  if (rate.code === 'CBHI') {
    const v = rate.value as { enabled: boolean; rate: number };
    return v.enabled ? pct(v.rate) : '—';
  }
  return pct((rate.value as { rate: number }).rate);
}

/** Payroll › Statutory rates: PAYE bands and contribution rates with effective dates. */
export function RatesPage() {
  const rates = useRates();
  const canWrite = usePermission(PAYROLL_WRITE_PERMISSIONS);
  const [editing, setEditing] = useState<StatutoryRateDto | null>(null);
  const unverified = rates.data?.some((r) => !r.verified) ?? false;
  return (
    <Can permission={PAYROLL_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Percent className="h-8 w-8" />} title={t.title} description={t.intro} />
        {unverified && <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{en.payroll.verifyBanner}</span></div>}
        <Card className="overflow-x-auto p-2">
          {rates.isLoading && <LoadingState />}
          {rates.data && (
            <table aria-label={t.title} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="rounded-l-lg px-4 py-3">{t.code}</th><th className="px-3 py-3">{t.value}</th><th className="px-3 py-3">{t.from}</th><th className="px-3 py-3">{t.verified}</th><th className="rounded-r-lg px-3 py-3" /></tr></thead>
              <tbody>
                {rates.data.map((rate) => (
                  <tr key={rate.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-medium">{rate.label}</td>
                    <td className="px-3 py-3 font-mono text-xs">{describe(rate)}</td>
                    <td className="px-3 py-3">{rate.validFrom}</td>
                    <td className="px-3 py-3"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${rate.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{rate.verified ? t.verified : t.unverified}</span></td>
                    <td className="px-3 py-3 text-right">{canWrite && <RowMenu label={en.common.actions} items={[{ label: t.edit, onSelect: () => setEditing(rate) }]} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        {editing && <RateDrawer key={editing.id} rate={editing} onClose={() => setEditing(null)} />}
      </div>
    </Can>
  );
}

type Band = { upTo: string; rate: string };
function RateDrawer({ rate, onClose }: { rate: StatutoryRateDto; onClose: () => void }) {
  const save = useSaveRate();
  const toast = useToast();
  const paye = rate.code === 'PAYE_BANDS' ? (rate.value as PayeBandsValue) : null;
  const cbhi = rate.code === 'CBHI' ? (rate.value as { enabled: boolean; rate: number }) : null;
  const [validFrom, setValidFrom] = useState(toKigaliIsoDate(new Date()));
  const [verified, setVerified] = useState(false);
  const [percent, setPercent] = useState(String(+((cbhi?.rate ?? (rate.value as { rate?: number }).rate ?? 0) * 100).toFixed(3)));
  const [enabled, setEnabled] = useState(cbhi?.enabled ?? true);
  const [deduct, setDeduct] = useState(paye?.deductContributions ?? true);
  const [bands, setBands] = useState<Band[]>(paye ? paye.bands.map((b) => ({ upTo: b.upTo === null ? '' : String(b.upTo), rate: String(+(b.rate * 100).toFixed(3)) })) : []);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const value = paye
      ? { deductContributions: deduct, bands: bands.map((b, i) => ({ upTo: i === bands.length - 1 || b.upTo === '' ? null : Number(b.upTo), rate: Number(b.rate) / 100 })) }
      : cbhi ? { enabled, rate: Number(percent) / 100 } : { rate: Number(percent) / 100 };
    try {
      await save.mutateAsync({ code: rate.code, validFrom, verified, value });
      toast.success(t.saved);
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  return (
    <Drawer open onClose={onClose} title={`${rate.label}`}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={t.from} required><input type="date" className="field-input" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} /></Field>
          {paye ? (
            <>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={deduct} onChange={(event) => setDeduct(event.target.checked)} /> {t.deductContributions}</label>
              {bands.map((band, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <Field label={`${t.band} ${i + 1}: ${t.upTo}`}>
                    <input className="field-input text-right" inputMode="numeric" disabled={i === bands.length - 1} placeholder={i === bands.length - 1 ? t.noLimit : ''} value={i === bands.length - 1 ? '' : band.upTo} onChange={(event) => setBands(bands.map((b, j) => (j === i ? { ...b, upTo: event.target.value.replace(/\D/g, '') } : b)))} />
                  </Field>
                  <Field label={t.rate}><input className="field-input text-right" inputMode="decimal" value={band.rate} onChange={(event) => setBands(bands.map((b, j) => (j === i ? { ...b, rate: event.target.value.replace(/[^0-9.]/g, '') } : b)))} /></Field>
                  <Button variant="ghost" size="sm" disabled={bands.length <= 1} onClick={() => setBands(bands.filter((_, j) => j !== i))}>{t.removeBand}</Button>
                </div>
              ))}
              <Button variant="secondary" size="sm" onClick={() => setBands([...bands.slice(0, -1), { upTo: '', rate: '0' }, bands[bands.length - 1]!])}>{t.addBand}</Button>
            </>
          ) : (
            <>
              {cbhi && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> {t.enabled}</label>}
              <Field label={t.rate}><input className="field-input text-right" inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value.replace(/[^0-9.]/g, ''))} /></Field>
            </>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} /> {t.markVerified}</label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="drawer-footer flex justify-end gap-2 border-t border-slate-100 p-4">
          <Button variant="secondary" onClick={onClose}>{en.hr.form.cancel}</Button>
          <Button type="submit" disabled={save.isPending}>{t.save}</Button>
        </div>
      </form>
    </Drawer>
  );
}
