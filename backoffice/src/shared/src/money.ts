import { Decimal } from 'decimal.js';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });
export { Decimal };
export const money = (value: Decimal.Value): Decimal => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const quantity = (value: Decimal.Value): Decimal => new Decimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
