/**
 * No sale above stock (CMSR-45, RRA #53, CIS 7.30, Test T10). Goods on a sale can never exceed the
 * available balance of the sale's warehouse; services (product type 3) skip the check.
 *
 * assertSellable() runs INSIDE the transaction that creates the invoice (step 33): it locks the
 * StockBalance rows (FOR UPDATE, sorted by item, the same lock the stock ledger takes), so two tills
 * cannot both sell the last unit. checkStock() gives the same answer without locking, for the POS.
 * The same item on several lines counts together.
 */
import type { Prisma } from '@prisma/client';
import { Decimal, quantity, type StockCheckDto, type StockCheckLineDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { insufficientStock, lockBalances } from '../stock/stockLedger.service.js';

type Tx = Prisma.TransactionClient;
export type SaleQtyLine = { itemId: string; qty: Decimal.Value };

type Need = { itemId: string; itemCd: string; name: string; service: boolean; requested: Decimal };

async function needs(db: Tx, companyId: string, lines: SaleQtyLine[]): Promise<Need[]> {
  const requested = new Map<string, Decimal>();
  for (const line of lines) requested.set(line.itemId, (requested.get(line.itemId) ?? new Decimal(0)).plus(quantity(line.qty)));
  const items = await db.item.findMany({
    where: { companyId, id: { in: [...requested.keys()] } },
    select: { id: true, itemCd: true, name: true, itemTyCd: true },
  });
  const byId = new Map(items.map((item) => [item.id, item]));
  return [...requested.entries()].map(([itemId, qty]) => {
    const item = byId.get(itemId);
    if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { itemId });
    return { itemId, itemCd: item.itemCd, name: item.name, service: item.itemTyCd === 'SERVICE', requested: qty };
  });
}

function toLine(need: Need, available: Decimal | null): StockCheckLineDto {
  return {
    itemId: need.itemId,
    itemCd: need.itemCd,
    name: need.name,
    requested: need.requested.toFixed(3),
    available: available === null ? '' : available.toFixed(3),
    service: need.service,
    sufficient: need.service || (available !== null && available.greaterThanOrEqualTo(need.requested)),
  };
}

/** Locks the goods' balances and throws 422 INSUFFICIENT_STOCK (details.lines) when one is short. */
export async function assertSellable(tx: Tx, input: { companyId: string; warehouseId: string; lines: SaleQtyLine[] }): Promise<void> {
  const goods = (await needs(tx, input.companyId, input.lines)).filter((need) => !need.service);
  if (goods.length === 0) return;
  const balances = await lockBalances(tx, input.warehouseId, goods.map((need) => need.itemId));
  const short = goods
    .map((need) => toLine(need, balances.get(need.itemId) ?? new Decimal(0)))
    .filter((line) => !line.sufficient);
  if (short.length > 0) throw insufficientStock(short.map(({ service: _s, sufficient: _ok, ...line }) => line));
}

/** Same result without locks (GET /sales/stock-check). */
export async function checkStock(db: Tx, input: { companyId: string; warehouseId: string; lines: SaleQtyLine[] }): Promise<StockCheckDto> {
  const all = await needs(db, input.companyId, input.lines);
  const goods = all.filter((need) => !need.service).map((need) => need.itemId);
  const rows = goods.length
    ? await db.stockBalance.findMany({ where: { warehouseId: input.warehouseId, itemId: { in: goods } }, select: { itemId: true, qty: true } })
    : [];
  const balances = new Map(rows.map((row) => [row.itemId, new Decimal(row.qty.toString())]));
  const lines = all.map((need) => toLine(need, need.service ? null : balances.get(need.itemId) ?? new Decimal(0)));
  return { ok: lines.every((line) => line.sufficient), warehouseId: input.warehouseId, lines };
}
