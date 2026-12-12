import clsx from 'clsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  LockKeyhole,
  Wallet,
} from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import {
  CASH_READ_PERMISSIONS,
  PERMISSIONS,
  closeCashShiftSchema,
  createCashMovementSchema,
  openCashShiftSchema,
  type CashMovementDto,
  type CashShiftDto,
} from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail, Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { formatMoney } from '../reports/format.js';
import {
  useCashMovements,
  useCashShifts,
  useCloseShift,
  useCreateMovement,
  useCurrentShift,
  useOpenShift,
} from './api.js';

const t = en.cash;
const STATUSES = ['', 'OPEN', 'CLOSED'] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function sum(list: { amount?: string }[]) {
  return list.reduce((total, row) => total + Number(row.amount ?? 0), 0);
}

/**
 * Sales > Cash desk (CMSR-68, CMSR-69): open the till, record cash in and out, watch the expected
 * drawer, and close the shift with the counted cash. Expected cash is computed by the API from the
 * approved invoices linked to the shift, never in the browser.
 */
export function CashPage() {
  const { activeBranchId } = useAuth();
  const canShift = usePermission([PERMISSIONS.CASH_SHIFT]);
  const canMove = usePermission([PERMISSIONS.CASH_MOVEMENT]);
  const [filter, setFilter] = useState<(typeof STATUSES)[number]>('');
  const [page, setPage] = useState(1);
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState<CashShiftDto | null>(null);
  const [moving, setMoving] = useState<'IN' | 'OUT' | null>(null);
  const current = useCurrentShift();
  const history = useCashShifts(page, filter);
  const movements = useCashMovements(current.data?.id);

  const shift = current.data ?? null;

  return (
    <Can permission={CASH_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Wallet className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            shift && canShift ? (
              <Button size="lg" variant="secondary" icon={<LockKeyhole className="h-5 w-5" />} onClick={() => setClosing(shift)}>
                {t.close}
              </Button>
            ) : undefined
          }
        />

        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <>
            <section aria-labelledby="current-shift-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 id="current-shift-heading" className="text-lg font-semibold text-slate-900">
                  {t.currentTitle}
                </h2>
                {shift && <Badge tone="green">{t.status.OPEN}</Badge>}
              </div>
              {current.isLoading && (
                <Card>
                  <LoadingState />
                </Card>
              )}
              {current.isError && (
                <ErrorState message={current.error.message} onRetry={() => void current.refetch()} />
              )}
              {current.data === null && (
                <Card className="p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                        <Banknote className="h-5 w-5" aria-hidden />
                      </span>
                      <div>
                        <p className="font-semibold text-slate-900">{t.openTitle}</p>
                        <p className="mt-0.5 max-w-prose text-sm text-slate-600">{t.openIntro}</p>
                      </div>
                    </div>
                    {canShift && (
                      <Button size="lg" onClick={() => setOpening(true)}>
                        {t.open}
                      </Button>
                    )}
                  </div>
                </Card>
              )}
              {shift && (
                <>
                  <ShiftSummary shift={shift} />
                  <div className="flex flex-wrap gap-2">
                    {canMove && (
                      <>
                        <Button variant="secondary" icon={<ArrowDownLeft className="h-4 w-4" />} onClick={() => setMoving('IN')}>
                          {t.cashIn}
                        </Button>
                        <Button variant="secondary" icon={<ArrowUpRight className="h-4 w-4" />} onClick={() => setMoving('OUT')}>
                          {t.cashOut}
                        </Button>
                      </>
                    )}
                  </div>
                </>
              )}
            </section>

            {shift && (
              <section aria-labelledby="movements-heading" className="space-y-3">
                <h2 id="movements-heading" className="text-lg font-semibold text-slate-900">
                  {t.movementsTitle}
                </h2>
                <Card className="overflow-hidden">
                  {movements.isLoading && <LoadingState />}
                  {movements.isError && (
                    <ErrorState message={movements.error.message} onRetry={() => void movements.refetch()} />
                  )}
                  {movements.data?.data.length === 0 && <EmptyState message={t.movementsEmpty} />}
                  {movements.data && movements.data.data.length > 0 && <MovementsTable rows={movements.data.data} total={sum(movements.data.data)} />}
                </Card>
              </section>
            )}

            <section aria-labelledby="history-heading" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="history-heading" className="text-lg font-semibold text-slate-900">
                  {t.historyTitle}
                </h2>
                <div role="tablist" aria-label={t.historyTitle} className="flex gap-1">
                  {STATUSES.map((value) => (
                    <button
                      key={value || 'all'}
                      type="button"
                      role="tab"
                      aria-selected={filter === value}
                      onClick={() => {
                        setFilter(value);
                        setPage(1);
                      }}
                      className={clsx(
                        'rounded-lg px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
                        filter === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100',
                      )}
                    >
                      {value === '' ? t.historyAll : t.status[value]}
                    </button>
                  ))}
                </div>
              </div>
              <Card className="overflow-hidden">
                {history.isLoading && <LoadingState />}
                {history.isError && <ErrorState message={history.error.message} onRetry={() => void history.refetch()} />}
                {history.data?.data.length === 0 && <EmptyState message={t.empty} />}
                {history.data && history.data.data.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-sm">
                      <caption className="sr-only">{t.historyTitle}</caption>
                      <thead>
                        <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                          <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.opened}</th>
                          <th scope="col" className="px-4 py-3">{t.columns.status}</th>
                          <th scope="col" className="px-4 py-3 text-right">{t.columns.sales}</th>
                          <th scope="col" className="px-4 py-3 text-right">{t.columns.expected}</th>
                          <th scope="col" className="px-4 py-3 text-right">{t.columns.counted}</th>
                          <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.variance}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.data.data.map((row) => (
                          <tr key={row.id} className="border-b border-slate-100 last:border-0">
                            <td className="px-4 py-3">
                              <span className="block font-medium text-slate-900">{when(row.openedAt)}</span>
                              {row.openedByName && <span className="text-xs text-slate-500">{t.by(row.openedByName)}</span>}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={row.status === 'OPEN' ? 'green' : 'slate'}>{t.status[row.status]}</Badge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatMoney(row.totals.saleTotal)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatMoney(row.totals.expectedCash)}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{row.totals.countedCash === null ? '—' : formatMoney(row.totals.countedCash)}</td>
                            <td className={clsx('whitespace-nowrap px-4 py-3 text-right font-mono font-semibold', row.totals.variance && Number(row.totals.variance) < 0 && 'text-red-700')}>
                              {row.totals.variance === null ? '—' : formatMoney(row.totals.variance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <Pager page={page} pageSize={25} total={history.data?.total ?? 0} onPage={setPage} />
              </Card>
            </section>
          </>
        )}

        {opening && <OpenShiftDialog onClose={() => setOpening(false)} />}
        {closing && <CloseShiftDialog shift={closing} onClose={() => setClosing(null)} />}
        {moving && shift && <MovementDialog shift={shift} type={moving} onClose={() => setMoving(null)} />}
      </div>
    </Can>
  );
}

function ShiftSummary({ shift }: { shift: CashShiftDto }) {
  const totals = shift.totals;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t.summary.openingFloat} value={formatMoney(totals.openingFloat)} icon={<Wallet className="h-4 w-4" aria-hidden />} />
        <Stat label={t.summary.cashSales} value={formatMoney(totals.cashSales)} icon={<ArrowDownLeft className="h-4 w-4" aria-hidden />} />
        <Stat label={t.summary.cashRefunds} value={formatMoney(totals.cashRefunds)} icon={<ArrowUpRight className="h-4 w-4" aria-hidden />} />
        <Stat
          label={t.summary.expectedCash}
          value={formatMoney(totals.expectedCash)}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
          emphasis
        />
      </div>
      <Card className="p-5">
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <Detail label={t.summary.cashIn} value={<span className="font-mono">{formatMoney(totals.cashIn)}</span>} />
          <Detail label={t.summary.cashOut} value={<span className="font-mono">{formatMoney(totals.cashOut)}</span>} />
          <Detail label={t.summary.countedCash} value={<span className="font-mono">{totals.countedCash === null ? '—' : formatMoney(totals.countedCash)}</span>} />
          <Detail
            label={t.summary.variance}
            value={
              <span className={clsx('font-mono font-semibold', totals.variance && Number(totals.variance) < 0 && 'text-red-700')}>
                {totals.variance === null ? '—' : formatMoney(totals.variance)}
              </span>
            }
          />
          <Detail label={t.openedAt} value={when(shift.openedAt)} />
          <Detail label={t.summary.sales} value={shift.totals.saleCount} />
          <Detail label={t.summary.refunds} value={shift.totals.refundCount} />
          <Detail label={t.summary.saleTotal} value={<span className="font-mono">{formatMoney(totals.saleTotal)}</span>} />
        </div>
        {shift.closingNote && <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-600">{shift.closingNote}</p>}
      </Card>
      {totals.payments.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <caption className="sr-only">{t.tenderTitle}</caption>
              <thead>
                <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                  <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.method}</th>
                  <th scope="col" className="px-4 py-3 text-right">{t.columns.salesCol}</th>
                  <th scope="col" className="px-4 py-3 text-right">{t.columns.refundsCol}</th>
                  <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.net}</th>
                </tr>
              </thead>
              <tbody>
                {totals.payments.map((row) => (
                  <tr key={row.methodCd} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-slate-900">{row.methodName}</span>
                      <span className="ml-2 font-mono text-xs text-slate-500">{row.methodCd}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono">{formatMoney(row.sales)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono">{formatMoney(row.refunds)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold">{formatMoney(row.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  icon,
  emphasis,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <Card className={clsx('p-4', emphasis && 'ring-1 ring-brand-200')}>
      <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </p>
      <p className={clsx('mt-1.5 font-mono text-xl font-bold', emphasis ? 'text-brand-700' : 'text-slate-900')}>{value}</p>
    </Card>
  );
}

function MovementsTable({ rows, total }: { rows: CashMovementDto[]; total: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-sm">
        <caption className="sr-only">{t.movementsTitle}</caption>
        <thead>
          <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
            <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.time}</th>
            <th scope="col" className="px-4 py-3">{t.columns.type}</th>
            <th scope="col" className="px-4 py-3">{t.columns.reason}</th>
            <th scope="col" className="px-4 py-3">{t.columns.reference}</th>
            <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.amount}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-slate-100 last:border-0">
              <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{when(row.occurredAt)}</td>
              <td className="px-4 py-2.5">
                <Badge tone={row.type === 'IN' ? 'green' : 'amber'}>{t.types[row.type]}</Badge>
              </td>
              <td className="px-4 py-2.5">
                <span className="font-medium text-slate-900">{row.reason}</span>
                {row.createdByName && <span className="block text-xs text-slate-500">{t.by(row.createdByName)}</span>}
              </td>
              <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{row.reference ?? '—'}</td>
              <td className={clsx('whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold', row.type === 'OUT' ? 'text-amber-800' : 'text-emerald-700')}>
                {row.type === 'OUT' ? '-' : '+'}
                {formatMoney(row.amount)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={4} className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
              {en.cash.summary.cashIn} − {en.cash.summary.cashOut}
            </th>
            <td className="px-4 py-3 text-right font-mono font-bold">{formatMoney(total.toFixed(2))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function OpenShiftDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const open = useOpenShift();
  const [openingFloat, setOpeningFloat] = useState('0.00');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = openCashShiftSchema.safeParse({ openingFloat, note });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
      return;
    }
    setErrors({});
    try {
      await open.mutateAsync(parsed.data);
      toast.success(t.opened);
      onClose();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Dialog open onClose={onClose} title={t.openTitle}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5" noValidate>
        <p className="text-sm text-slate-600">{t.openIntro}</p>
        <Field label={t.openingFloat} required error={errors.openingFloat} hint={t.openingFloatHint}>
          <input
            autoFocus
            id="cash-opening-float"
            inputMode="decimal"
            className="field-input"
            value={openingFloat}
            onChange={(event) => setOpeningFloat(event.target.value)}
            aria-invalid={Boolean(errors.openingFloat) || undefined}
          />
        </Field>
        <Field label={t.note} error={errors.note}>
          <textarea id="cash-open-note" className="field-input min-h-[72px]" maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={open.isPending}>
            {open.isPending ? t.opening : t.open}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CloseShiftDialog({ shift, onClose }: { shift: CashShiftDto; onClose: () => void }) {
  const toast = useToast();
  const close = useCloseShift(shift.id);
  const [countedCash, setCountedCash] = useState(shift.totals.expectedCash);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const variance = Number(countedCash) - Number(shift.totals.expectedCash);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = closeCashShiftSchema.safeParse({ countedCash, note });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
      return;
    }
    setErrors({});
    try {
      await close.mutateAsync(parsed.data);
      toast.success(t.closed);
      onClose();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Dialog open onClose={onClose} title={t.closeTitle}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5" noValidate>
        <p className="text-sm text-slate-600">{t.closeIntro}</p>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4">
          <Detail label={t.summary.expectedCash} value={<span className="font-mono font-semibold">{formatMoney(shift.totals.expectedCash)}</span>} />
          <Detail
            label={t.summary.variance}
            value={
              <span className={clsx('font-mono font-semibold', Number.isFinite(variance) && variance < 0 && 'text-red-700')} aria-live="polite">
                {Number.isFinite(variance) ? formatMoney(variance.toFixed(2)) : '—'}
              </span>
            }
          />
        </dl>
        <Field label={t.countedCash} required error={errors.countedCash} hint={t.varianceHint}>
          <input
            autoFocus
            id="cash-counted"
            inputMode="decimal"
            className="field-input"
            value={countedCash}
            onChange={(event) => setCountedCash(event.target.value)}
            aria-invalid={Boolean(errors.countedCash) || undefined}
          />
        </Field>
        <Field label={t.closingNote} error={errors.note}>
          <textarea id="cash-close-note" className="field-input min-h-[72px]" maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={close.isPending}>
            {close.isPending ? t.closing : t.close}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MovementDialog({ shift, type, onClose }: { shift: CashShiftDto; type: 'IN' | 'OUT'; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateMovement();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const heading = type === 'IN' ? t.cashIn : t.cashOut;
  const formId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = createCashMovementSchema.safeParse({ type, amount, reason, reference });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
      return;
    }
    setErrors({});
    try {
      await create.mutateAsync(parsed.data);
      toast.success(t.saved);
      onClose();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Dialog open onClose={onClose} title={heading}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5" noValidate aria-describedby={`${formId}-intro`}>
        <p id={`${formId}-intro`} className="text-sm text-slate-600">
          {t.movementIntro}
        </p>
        <dl className="rounded-xl bg-slate-50 p-4">
          <Detail label={t.summary.expectedCash} value={<span className="font-mono font-semibold">{formatMoney(shift.totals.expectedCash)}</span>} />
        </dl>
        <Field label={t.amount} required error={errors.amount}>
          <input
            autoFocus
            id="cash-movement-amount"
            inputMode="decimal"
            className="field-input"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={Boolean(errors.amount) || undefined}
          />
        </Field>
        <Field label={t.reason} required error={errors.reason}>
          <input
            id="cash-movement-reason"
            className="field-input"
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={Boolean(errors.reason) || undefined}
          />
        </Field>
        <Field label={t.reference} error={errors.reference}>
          <input id="cash-movement-reference" className="field-input" maxLength={50} value={reference} onChange={(event) => setReference(event.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? t.saving : t.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
