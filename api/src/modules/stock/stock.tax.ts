/**
 * Tax rates for stock movements (VAT-inclusive prices, AGENTS §5.6). The tax maths itself is
 * @cmsr/tax-engine (CMSR-57); this file only loads the rates from TaxRate (RRA code class 04).
 */
import { Decimal } from '@cmsr/shared';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors.js';

type Tx = Prisma.TransactionClient;

/** Rates (percent) of the given tax types; 422 TAX_RATE_MISSING when one is not configured. */
export async function taxRates(tx: Tx, taxTypes: Iterable<string>): Promise<Record<string, Decimal>> {
  const codes = [...new Set(taxTypes)];
  const rows = await tx.taxRate.findMany({ where: { code: { in: codes } } });
  const rates: Record<string, Decimal> = Object.fromEntries(rows.map((row) => [row.code, new Decimal(row.rate.toString())]));
  for (const code of codes) {
    if (!rates[code]) throw new AppError(422, 'TAX_RATE_MISSING', `No tax rate is configured for tax type ${code}`, { taxTyCd: code });
  }
  return rates;
}
