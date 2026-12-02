import type { CartLine } from './cart.js';
import type { PriceGroup } from '@cmsr/shared';
import type { ClientSectionValue } from '@cmsr/shared/react';
/**
 * Hold / recall carts (CMSR-49), stored in IndexedDB on this till so a parked sale survives a reload.
 * Nothing here is fiscal: a held cart is not an invoice until it is paid and signed.
 */
export type HeldCart = {
    id: string;
    heldAt: string;
    label: string;
    lines: CartLine[];
    client: ClientSectionValue;
    priceGroup: PriceGroup | null;
};
export declare function holdCart(cart: {
    lines: CartLine[];
    client: ClientSectionValue;
    priceGroup: PriceGroup | null;
}): Promise<HeldCart>;
export declare function listHeldCarts(): Promise<HeldCart[]>;
/** Takes the cart out of the store (recall = it becomes the current cart again). */
export declare function recallCart(id: string): Promise<HeldCart | null>;
