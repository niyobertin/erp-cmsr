import type { LeaveBalanceDto, LeaveRequestDto } from '@cmsr/shared';
import { Card } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';

const l = en.hr.leave;
const statusStyle: Record<string, string> = { PENDING: 'bg-amber-50 text-amber-700', APPROVED: 'bg-emerald-50 text-emerald-700', REJECTED: 'bg-red-50 text-red-700', CANCELLED: 'bg-slate-100 text-slate-600' };
export const LeaveStatusPill = ({ status }: { status: string }) => (
  <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${statusStyle[status] ?? ''}`}>{en.hr.leaveStatuses[status] ?? status}</span>
);

/** Leave balance of the year: entitled, taken and left per leave type. */
export function BalanceTable({ balances }: { balances: LeaveBalanceDto[] }) {
  return (
    <Card className="overflow-hidden">
      <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-800">{l.balance} {balances[0]?.year}</h3>
      <table aria-label={l.balance} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
        <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="px-4 py-3">{l.type}</th><th className="px-3 py-3 text-right">{l.entitled}</th><th className="px-3 py-3 text-right">{l.taken}</th><th className="px-3 py-3 text-right">{l.remaining}</th></tr></thead>
        <tbody>
          {balances.map((b) => (
            <tr key={b.type} className="border-b border-slate-100 last:border-0">
              <td className="px-4 py-3">{en.hr.leaveTypes[b.type]}</td>
              <td className="px-3 py-3 text-right">{b.entitledDays ?? l.unlimited}</td>
              <td className="px-3 py-3 text-right">{b.takenDays}</td>
              <td className="px-3 py-3 text-right font-medium">{b.remainingDays ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Leave requests; `actions` adds a decision cell (inbox). */
export function LeaveTable({ rows, showEmployee = false, actions }: { rows: LeaveRequestDto[]; showEmployee?: boolean; actions?: (row: LeaveRequestDto) => React.ReactNode }) {
  if (rows.length === 0) return <Card className="p-6 text-sm text-slate-500">{l.empty}</Card>;
  return (
    <Card className="overflow-x-auto">
      <table aria-label={l.title} className="w-full min-w-[760px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
        <thead>
          <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
            {showEmployee && <th className="px-4 py-3">{l.employee}</th>}
            <th className="px-3 py-3">{l.type}</th><th className="px-3 py-3">{l.from}</th><th className="px-3 py-3">{l.to}</th><th className="px-3 py-3 text-right">{l.days}</th><th className="px-3 py-3">{l.status}</th>
            {actions && <th className="px-3 py-3">{l.actions}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-slate-100 last:border-0">
              {showEmployee && <td className="px-4 py-3 font-medium">{row.employeeName}</td>}
              <td className="px-3 py-3">{en.hr.leaveTypes[row.type]}{row.reason && <span className="block text-xs text-slate-500">{row.reason}</span>}</td>
              <td className="px-3 py-3">{row.fromDate}</td><td className="px-3 py-3">{row.toDate}</td><td className="px-3 py-3 text-right">{row.days}</td>
              <td className="px-3 py-3"><LeaveStatusPill status={row.status} /></td>
              {actions && <td className="px-3 py-3">{actions(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
