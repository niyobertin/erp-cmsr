import { ApiClientError } from '@cmsr/shared';
import { en } from '../../i18n/en.js';
const t = en.customers;
/** Maps the lookup answer (200 / 422 TAXPAYER_DISCARDED / 404 TAXPAYER_NOT_FOUND / other) to a check. */
export function toTaxpayerCheck(tin, outcome) {
    if ('taxpayer' in outcome)
        return { tin, state: 'active', taxpayer: outcome.taxpayer };
    const error = outcome.error;
    if (error instanceof ApiClientError && error.code === 'TAXPAYER_DISCARDED') {
        const taxpayer = error.details?.taxpayer ?? null;
        return { tin, state: 'discarded', taxpayer, message: error.message };
    }
    if (error instanceof ApiClientError && error.code === 'TAXPAYER_NOT_FOUND')
        return { tin, state: 'notFound', message: t.taxpayer.notFound };
    return { tin, state: 'error', message: error instanceof Error ? error.message : en.common.error };
}
//# sourceMappingURL=taxpayerCheck.js.map