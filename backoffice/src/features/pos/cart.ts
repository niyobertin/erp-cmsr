import { create } from 'zustand';
import { Decimal, resolvePrice, type CustomerDto, type PosItemDto, type PriceGroup } from '@cmsr/shared';
import { EMPTY_CLIENT, type ClientSectionValue } from '@cmsr/shared/react';
import { computeLine, computeTotals, type TaxTotals } from '@cmsr/tax-engine';

/**
 * Till cart (CMSR-49), Zustand. Prices follow the buyer's price group (resolvePrice, step 19); totals
 * come from @cmsr/tax-engine, the same functions the API uses, so the screen matches the receipt.
 * Every cart has its own Idempotency-Key: a retried Pay never signs twice (step 33).
 */
export type CartLine = { item: PosItemDto; qty: string; discountRate: string };

export type CartState = {
  key: string;
  lines: CartLine[];
  client: ClientSectionValue;
  /** Price group of the sale: the customer's when one is picked, or chosen by hand; null = retail (default price). */
  priceGroup: PriceGroup | null;
  setPriceGroup: (group: PriceGroup | null) => void;
  add: (item: PosItemDto, qty?: string) => void;
  setQty: (itemId: string, qty: string) => void;
  step: (itemId: string, delta: 1 | -1) => void;
  setDiscount: (itemId: string, discountRate: string) => void;
  remove: (itemId: string) => void;
  setClient: (client: ClientSectionValue) => void;
  setCustomer: (customer: CustomerDto | null) => void;
  load: (state: { lines: CartLine[]; client: ClientSectionValue; priceGroup?: PriceGroup | null }) => void;
  clear: () => void;
};

export const newCartKey = (): string => crypto.randomUUID();

/** Quantity typed by the cashier: digits with up to 3 decimals. */
export const QTY_PATTERN = /^\d{0,10}(\.\d{0,3})?$/;

const toQty = (value: Decimal) => value.toDecimalPlaces(3).toFixed(3).replace(/\.?0+$/, '') || '0';

const createCartStore = () => create<CartState>((set) => ({
  key: newCartKey(),
  lines: [],
  client: EMPTY_CLIENT,
  priceGroup: null,
  setPriceGroup: (priceGroup) => set({ priceGroup }),
  add: (item, qty = '1') =>
    set((state) => {
      const existing = state.lines.find((line) => line.item.id === item.id);
      if (existing) {
        return { lines: state.lines.map((line) => (line === existing ? { ...line, qty: toQty(new Decimal(line.qty || '0').plus(qty)) } : line)) };
      }
      return { lines: [...state.lines, { item, qty, discountRate: '' }] };
    }),
  setQty: (itemId, qty) =>
    set((state) => (QTY_PATTERN.test(qty) ? { lines: state.lines.map((line) => (line.item.id === itemId ? { ...line, qty } : line)) } : {})),
  step: (itemId, delta) =>
    set((state) => ({
      lines: state.lines.flatMap((line) => {
        if (line.item.id !== itemId) return [line];
        const next = new Decimal(line.qty || '0').plus(delta);
        return next.lessThanOrEqualTo(0) ? [] : [{ ...line, qty: toQty(next) }];
      }),
    })),
  setDiscount: (itemId, discountRate) =>
    set((state) => (/^\d{0,3}(\.\d{0,2})?$/.test(discountRate) ? { lines: state.lines.map((line) => (line.item.id === itemId ? { ...line, discountRate } : line)) } : {})),
  remove: (itemId) => set((state) => ({ lines: state.lines.filter((line) => line.item.id !== itemId) })),
  setClient: (client) => set({ client }),
  // Picking a customer re-prices the cart with their price group (CMSR-38 / 49).
  setCustomer: (customer) => set({ client: { ...EMPTY_CLIENT, customer, custMobile: customer?.mobile ?? '' }, priceGroup: groupOf(customer) }),
  load: ({ lines, client, priceGroup }) => set({ lines, client, priceGroup: priceGroup ?? groupOf(client.customer), key: newCartKey() }),
  clear: () => set({ lines: [], client: EMPTY_CLIENT, priceGroup: null, key: newCartKey() }),
}));

export const useCart = createCartStore();
export const useTrainingCart = createCartStore();
export const useProformaCart = createCartStore();

export type PricedLine = CartLine & {
  unitPrice: Decimal;
  total: Decimal;
  taxAmt: Decimal;
  discountAmt: Decimal;
  valid: boolean;
};

/** A customer's price group (1–5), or null for the default (retail) price. */
export function groupOf(customer: CustomerDto | null | undefined): PriceGroup | null {
  const group = customer?.priceGroup;
  return group && group >= 1 && group <= 5 ? (group as PriceGroup) : null;
}

/** Lines priced for the price group and the cart totals, with the tax engine. */
export function priceCart(lines: CartLine[], group: PriceGroup | null, rates: Record<string, string>): { lines: PricedLine[]; totals: TaxTotals; count: number } {
  const priced = lines.map((line): PricedLine => {
    const unitPrice = resolvePrice(
      {
        defaultPrice: line.item.defaultPrice,
        priceL1: line.item.priceL1,
        priceL2: line.item.priceL2,
        priceL3: line.item.priceL3,
        priceL4: line.item.priceL4,
        priceL5: line.item.priceL5,
      },
      group,
    );
    const qty = new Decimal(line.qty || '0');
    if (!qty.greaterThan(0)) return { ...line, unitPrice, total: new Decimal(0), taxAmt: new Decimal(0), discountAmt: new Decimal(0), valid: false };
    const result = computeLine({ qty: qty.toString(), unitPrice: unitPrice.toString(), discountRate: line.discountRate || '0', taxTyCd: line.item.taxTyCd }, rates);
    return {
      ...line,
      unitPrice,
      total: new Decimal(result.totalAmt.toString()),
      taxAmt: new Decimal(result.taxAmt.toString()),
      discountAmt: new Decimal(result.discountAmt.toString()),
      valid: true,
    };
  });
  const totals = computeTotals(
    priced.filter((line) => line.valid).map((line) => ({ taxTyCd: line.item.taxTyCd as 'A', taxableAmt: line.total })),
    rates,
  );
  return { lines: priced, totals, count: priced.length };
}
