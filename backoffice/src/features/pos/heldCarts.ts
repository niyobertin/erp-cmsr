import { openDB, type IDBPDatabase } from 'idb';
import type { CartLine } from './cart.js';
import type { PriceGroup } from '@cmsr/shared';
import type { ClientSectionValue } from '@cmsr/shared/react';

/**
 * Hold / recall carts (CMSR-49), stored in IndexedDB on this till so a parked sale survives a reload.
 * Nothing here is fiscal: a held cart is not an invoice until it is paid and signed.
 */
export type HeldCart = { id: string; heldAt: string; label: string; lines: CartLine[]; client: ClientSectionValue; priceGroup: PriceGroup | null };

let db: Promise<IDBPDatabase> | null = null;
const open = () => (db ??= openDB('cmsr-pos', 1, { upgrade: (upgrade) => upgrade.createObjectStore('held', { keyPath: 'id' }) }));

export async function holdCart(cart: { lines: CartLine[]; client: ClientSectionValue; priceGroup: PriceGroup | null }): Promise<HeldCart> {
  const held: HeldCart = {
    id: crypto.randomUUID(),
    heldAt: new Date().toISOString(),
    label: cart.client.customer?.name ?? `${cart.lines.length} item${cart.lines.length === 1 ? '' : 's'}`,
    lines: cart.lines,
    client: cart.client,
    priceGroup: cart.priceGroup,
  };
  await (await open()).put('held', held);
  return held;
}

export async function listHeldCarts(): Promise<HeldCart[]> {
  const all = (await (await open()).getAll('held')) as HeldCart[];
  return all.sort((a, b) => a.heldAt.localeCompare(b.heldAt));
}

/** Takes the cart out of the store (recall = it becomes the current cart again). */
export async function recallCart(id: string): Promise<HeldCart | null> {
  const store = await open();
  const held = (await store.get('held', id)) as HeldCart | undefined;
  if (!held) return null;
  await store.delete('held', id);
  return held;
}
