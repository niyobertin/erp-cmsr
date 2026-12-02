import { ApiClientError, type TaxpayerDto } from '@cmsr/shared';
import { en } from '../../i18n/en.js';

const t = en.customers;

/** Result of "Check with RRA" for the TIN currently in the field. */
export type TaxpayerCheck =
  | { tin: string; state: 'active'; taxpayer: TaxpayerDto }
  | { tin: string; state: 'discarded'; taxpayer: TaxpayerDto | null; message: string }
  | { tin: string; state: 'notFound' | 'error'; message: string };

/** Maps the lookup answer (200 / 422 TAXPAYER_DISCARDED / 404 TAXPAYER_NOT_FOUND / other) to a check. */
export function toTaxpayerCheck(tin: string, outcome: { taxpayer: TaxpayerDto } | { error: unknown }): TaxpayerCheck {
  if ('taxpayer' in outcome) return { tin, state: 'active', taxpayer: outcome.taxpayer };
  const error = outcome.error;
  if (error instanceof ApiClientError && error.code === 'TAXPAYER_DISCARDED') {
    const taxpayer = (error.details as { taxpayer?: TaxpayerDto } | undefined)?.taxpayer ?? null;
    return { tin, state: 'discarded', taxpayer, message: error.message };
  }
  if (error instanceof ApiClientError && error.code === 'TAXPAYER_NOT_FOUND') return { tin, state: 'notFound', message: t.taxpayer.notFound };
  return { tin, state: 'error', message: error instanceof Error ? error.message : en.common.error };
}

