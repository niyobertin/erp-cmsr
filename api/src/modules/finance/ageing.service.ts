import {
  AGEING_BUCKETS,
  AGEING_LABELS,
  Decimal,
  kigaliDayStart,
  toKigaliIsoDate,
  type AgeingBucket,
  type AgeingDto,
  type AgeingPartyDto,
} from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';
import { loadRules } from '../accounting/ledger.service.js';
import type { ExportTable } from '../reports/tableExport.js';

/**
 * AR / AP ageing (CMSR-72). Open balances come straight from the credit invoices (ar.service rules) and credit
 * purchases (ap.service rules), so the numbers match the customer and supplier statements. The ledger account (receivable /
 * payable posting rule) is shown next to the total and a difference is flagged.
 * Open balances are the balances now; `asOf` moves the day the days past due are counted to.
 */
const DAY = 86_400_000;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const zero = (): Record<AgeingBucket, Decimal> => ({ current: new Decimal(0), d0_30: new Decimal(0), d31_60: new Decimal(0), d61_90: new Decimal(0), d90plus: new Decimal(0) });
const fmt = (buckets: Record<AgeingBucket, Decimal>): Record<AgeingBucket, string> =>
  Object.fromEntries(AGEING_BUCKETS.map((key) => [key, d2(buckets[key]).toFixed(2)])) as Record<AgeingBucket, string>;

export const bucketOf = (daysPastDue: number): AgeingBucket =>
  daysPastDue < 0 ? 'current' : daysPastDue <= 30 ? 'd0_30' : daysPastDue <= 60 ? 'd31_60' : daysPastDue <= 90 ? 'd61_90' : 'd90plus';

const daysBetween = (dueIso: string, asOfIso: string) =>
  Math.round((kigaliDayStart(asOfIso).getTime() - kigaliDayStart(dueIso).getTime()) / DAY);

type Raw = { partyId: string; name: string; id: string; reference: string; dueIso: string; open: Decimal };

function build(kind: 'AR' | 'AP', asOf: string, raws: Raw[], credits: Map<string, Decimal>, ledger: AgeingDto['ledger']): AgeingDto {
  const byParty = new Map<string, { name: string; docs: AgeingPartyDto['documents']; sums: Record<AgeingBucket, Decimal> }>();
  const totals = zero();
  for (const raw of raws) {
    const days = daysBetween(raw.dueIso, asOf);
    const bucket = bucketOf(days);
    const entry = byParty.get(raw.partyId) ?? { name: raw.name, docs: [], sums: zero() };
    entry.docs.push({ id: raw.id, reference: raw.reference, dueDate: raw.dueIso, daysPastDue: days, bucket, openBalance: d2(raw.open).toFixed(2) });
    entry.sums[bucket] = entry.sums[bucket].plus(raw.open);
    totals[bucket] = totals[bucket].plus(raw.open);
    byParty.set(raw.partyId, entry);
  }
  const parties: AgeingPartyDto[] = [...byParty.entries()]
    .map(([partyId, entry]) => ({
      partyId,
      name: entry.name,
      buckets: fmt(entry.sums),
      total: d2(AGEING_BUCKETS.reduce((sum, key) => sum.plus(entry.sums[key]), new Decimal(0))).toFixed(2),
      credit: d2(credits.get(partyId) ?? 0).toFixed(2),
      documents: entry.docs.sort((a, b) => b.daysPastDue - a.daysPastDue),
    }))
    .sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name));
  const total = AGEING_BUCKETS.reduce((sum, key) => sum.plus(totals[key]), new Decimal(0));
  // Credits of parties with no open document still reduce what the ledger shows.
  const creditSum = [...credits.values()].reduce((sum, value) => sum.plus(value), new Decimal(0));
  const net = total.minus(creditSum);
  const difference = new Decimal(ledger.balance).minus(net);
  return {
    kind,
    asOf,
    parties,
    totals: fmt(totals),
    total: d2(total).toFixed(2),
    credits: d2(creditSum).toFixed(2),
    net: d2(net).toFixed(2),
    ledger,
    difference: d2(difference).toFixed(2),
    reconciled: d2(difference).isZero(),
  };
}

async function ledgerBalance(companyId: string, ruleKey: 'RECEIVABLE' | 'PAYABLE') {
  const rules = await prisma.$transaction((tx) => loadRules(tx, companyId));
  const account = await prisma.account.findUniqueOrThrow({ where: { id: rules.get(ruleKey)! } });
  const sums = await prisma.journalLine.aggregate({ where: { accountId: account.id, entry: { companyId } }, _sum: { debit: true, credit: true } });
  const debit = new Decimal((sums._sum.debit ?? 0).toString());
  const credit = new Decimal((sums._sum.credit ?? 0).toString());
  return { accountCode: account.code, accountName: account.name, balance: d2(ruleKey === 'RECEIVABLE' ? debit.minus(credit) : credit.minus(debit)).toFixed(2) };
}

export async function arAgeing(companyId: string, asOf: string = toKigaliIsoDate(new Date())): Promise<AgeingDto> {
  const rows = await prisma.salesInvoice.findMany({
    where: { companyId, salesType: 'NORMAL', receiptType: 'SALE', status: { in: ['APPROVED', 'REFUNDED'] }, openBalance: { gt: 0 } },
    select: { id: true, invcNo: true, customerId: true, custName: true, salesDate: true, dueDate: true, openBalance: true },
  });
  const customers = new Map((await prisma.customer.findMany({ where: { companyId }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const raws: Raw[] = rows.map((row) => ({
    partyId: row.customerId ?? 'none',
    name: (row.customerId ? customers.get(row.customerId) : null) ?? row.custName ?? 'Customer not named',
    id: row.id,
    reference: `NS ${row.invcNo}`,
    dueIso: toKigaliIsoDate(row.dueDate ?? row.salesDate),
    open: new Decimal(row.openBalance.toString()),
  }));
  const credit = await prisma.partyCredit.findMany({ where: { companyId, partyType: 'CUSTOMER', balance: { gt: 0 } } });
  const credits = new Map(credit.map((row) => [row.partyId, new Decimal(row.balance.toString())]));
  return build('AR', asOf, raws, credits, await ledgerBalance(companyId, 'RECEIVABLE'));
}

export async function apAgeing(companyId: string, asOf: string = toKigaliIsoDate(new Date())): Promise<AgeingDto> {
  const rows = await prisma.purchase.findMany({
    where: { companyId, receiptTypeCd: 'P', status: 'APPROVED', openBalance: { gt: 0 } },
    select: { id: true, purchaseNo: true, supplierId: true, supplierName: true, purchasedAt: true, openBalance: true },
  });
  const suppliers = new Map((await prisma.supplier.findMany({ where: { companyId }, select: { id: true, name: true, paymentTermDays: true } })).map((s) => [s.id, s]));
  const raws: Raw[] = rows.map((row) => {
    const supplier = row.supplierId ? suppliers.get(row.supplierId) : undefined;
    const due = new Date(kigaliDayStart(toKigaliIsoDate(row.purchasedAt)).getTime() + (supplier?.paymentTermDays ?? 0) * DAY);
    return {
      partyId: row.supplierId ?? `n:${row.supplierName}`,
      name: supplier?.name ?? row.supplierName,
      id: row.id,
      reference: row.purchaseNo,
      dueIso: toKigaliIsoDate(due),
      open: new Decimal(row.openBalance.toString()),
    };
  });
  const advances = await prisma.partyPayment.groupBy({ by: ['partyId'], where: { companyId, partyType: 'SUPPLIER', unallocated: { gt: 0 } }, _sum: { unallocated: true } });
  const credits = new Map(advances.map((row) => [row.partyId, new Decimal((row._sum.unallocated ?? 0).toString())]));
  return build('AP', asOf, raws, credits, await ledgerBalance(companyId, 'PAYABLE'));
}

/** The ageing as the one table the CSV / Excel / PDF exporters render. */
export function ageingTable(report: AgeingDto): ExportTable {
  const title = `${report.kind === 'AR' ? 'Receivables' : 'Payables'} ageing as of ${report.asOf}`;
  const columns: ExportTable['columns'] = [
    { key: 'name', label: report.kind === 'AR' ? 'Customer' : 'Supplier', align: 'left' },
    ...AGEING_BUCKETS.map((key) => ({ key, label: AGEING_LABELS[key], align: 'right' as const })),
    { key: 'total', label: 'Total', align: 'right' },
  ];
  return {
    title,
    columns,
    rows: report.parties.map((party) => ({ name: party.name, ...party.buckets, total: party.total })),
    totals: { name: 'Total', ...report.totals, total: report.total },
  };
}
