import { type TaxpayerDto } from '@cmsr/shared';
/** Result of "Check with RRA" for the TIN currently in the field. */
export type TaxpayerCheck = {
    tin: string;
    state: 'active';
    taxpayer: TaxpayerDto;
} | {
    tin: string;
    state: 'discarded';
    taxpayer: TaxpayerDto | null;
    message: string;
} | {
    tin: string;
    state: 'notFound' | 'error';
    message: string;
};
/** Maps the lookup answer (200 / 422 TAXPAYER_DISCARDED / 404 TAXPAYER_NOT_FOUND / other) to a check. */
export declare function toTaxpayerCheck(tin: string, outcome: {
    taxpayer: TaxpayerDto;
} | {
    error: unknown;
}): TaxpayerCheck;
