import { CODE_CLASSES, PERMISSIONS, type PosBootstrapDto } from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { getSettings } from '../settings/settings.service.js';

const money = (value: { toFixed(dp: number): string } | null) => (value === null ? null : value.toFixed(2));

/**
 * GET /pos/bootstrap: everything the till needs to start and sell (active catalogue with prices,
 * categories, payment methods, tax rates, branch receipt messages, settings, the cashier's override
 * right). Selling itself always goes through the API (no offline receipts).
 */
export async function bootstrap(ctx: { userId: string; roleId: string | null; companyId: string; branchId: string }): Promise<Omit<PosBootstrapDto, 'generatedAt'>> {
  const [company, branch, user, items, categories, methods, rates, settings, held, stock] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { tradeName: true, tin: true } }),
    prisma.branch.findUniqueOrThrow({ where: { id: ctx.branchId }, select: { id: true, name: true, bhfId: true, topMessage: true, bottomMessage: true } }),
    prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { id: true, username: true, fullName: true } }),
    prisma.item.findMany({
      where: { companyId: ctx.companyId, active: true },
      orderBy: [{ name: 'asc' }, { itemCd: 'asc' }],
      select: { id: true, itemCd: true, name: true, barcode: true, categoryId: true, itemTyCd: true, taxTyCd: true, trackExpiry: true, defaultPrice: true, priceL1: true, priceL2: true, priceL3: true, priceL4: true, priceL5: true },
    }),
    prisma.category.findMany({ where: { companyId: ctx.companyId, active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, parentId: true } }),
    prisma.code.findMany({ where: { cls: CODE_CLASSES.PAYMENT_METHOD, active: true }, orderBy: { cd: 'asc' }, select: { cd: true, name: true } }),
    prisma.taxRate.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, select: { code: true, rate: true } }),
    getSettings({ companyId: ctx.companyId }),
    ctx.roleId ? getRolePermissions(ctx.roleId) : Promise.resolve(new Set<string>()),
    // Stock on hand in the branch's warehouses (ledger balances), so the till never offers goods it has not got.
    prisma.stockBalance.groupBy({ by: ['itemId'], where: { warehouse: { branchId: ctx.branchId }, item: { companyId: ctx.companyId } }, _sum: { qty: true } }),
  ]);
  const onHand = new Map(stock.map((row) => [row.itemId, row._sum.qty?.toFixed(3) ?? '0.000']));
  return {
    company: { tradeName: company.tradeName, tin: company.tin ?? '' },
    branch,
    cashier: user,
    items: items.map((item) => ({
      ...item,
      defaultPrice: item.defaultPrice.toFixed(2),
      priceL1: money(item.priceL1),
      priceL2: money(item.priceL2),
      priceL3: money(item.priceL3),
      priceL4: money(item.priceL4),
      priceL5: money(item.priceL5),
      availableQty: item.itemTyCd === 'SERVICE' ? null : (onHand.get(item.id) ?? '0.000'),
    })),
    categories,
    paymentMethods: methods.map((method) => ({ cd: method.cd, name: method.name })),
    taxRates: rates.map((rate) => ({ code: rate.code, rate: rate.rate.toFixed(2) })),
    settings: { receiptWidth: settings.receiptWidth, maxLineDiscountPct: settings.maxLineDiscountPct, requireClientMobile: settings.requireClientMobile },
    canOverridePrice: held.has(PERMISSIONS.SALES_DISCOUNT_OVERRIDE),
  };
}
