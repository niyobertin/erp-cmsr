import type { PrismaClient } from '@prisma/client';
import {
  Decimal,
  addDaysIso,
  kigaliDayStart,
  kigaliMonthRange,
  money,
  toKigaliIsoDate,
} from '@cmsr/shared';

/**
 * Demo business rows for the dashboard (items, sales, purchases, expenses, cash and bank balances)
 * for one branch: the previous month and the current month up to now. Development only.
 * Values come from a seeded random generator, so every branch gets the same believable pattern
 * with its own variation, and nothing is copied from fixed sample figures.
 */

const ITEMS: { name: string; unit: string; cost: number; markup: number }[] = [
  { name: 'Inyange Milk 1L', unit: 'U', cost: 900, markup: 1.25 },
  { name: 'Inyange Water 500ml', unit: 'U', cost: 300, markup: 1.5 },
  { name: 'Azam Bread', unit: 'U', cost: 1200, markup: 1.25 },
  { name: 'Sugar 1kg', unit: 'KG', cost: 1500, markup: 1.2 },
  { name: 'Rice (Basmati) 5kg', unit: 'U', cost: 9500, markup: 1.18 },
  { name: 'Cooking Oil 3L', unit: 'U', cost: 8200, markup: 1.2 },
  { name: 'Primus Beer 72cl', unit: 'U', cost: 1000, markup: 1.3 },
  { name: 'Mützig 33cl', unit: 'U', cost: 900, markup: 1.35 },
  { name: 'Fanta Orange 50cl', unit: 'U', cost: 500, markup: 1.4 },
  { name: 'Coca-Cola 50cl', unit: 'U', cost: 500, markup: 1.4 },
  { name: 'Rwanda Tea 250g', unit: 'U', cost: 2300, markup: 1.3 },
  { name: 'Maize Flour 2kg', unit: 'U', cost: 1800, markup: 1.22 },
  { name: 'Beans 1kg', unit: 'KG', cost: 1100, markup: 1.25 },
  { name: 'Soap Bar', unit: 'U', cost: 600, markup: 1.4 },
  { name: 'Toothpaste 100ml', unit: 'U', cost: 1400, markup: 1.35 },
  { name: 'Toilet Paper 10 pack', unit: 'U', cost: 4500, markup: 1.25 },
  { name: 'Detergent 1kg', unit: 'U', cost: 2600, markup: 1.3 },
  { name: 'Salt 1kg', unit: 'KG', cost: 400, markup: 1.5 },
  { name: 'Eggs (tray of 30)', unit: 'U', cost: 4200, markup: 1.2 },
  { name: 'Tomato Paste 400g', unit: 'U', cost: 1300, markup: 1.3 },
  { name: 'Spaghetti 500g', unit: 'U', cost: 1000, markup: 1.35 },
  { name: 'Peanut Butter 400g', unit: 'U', cost: 2800, markup: 1.3 },
  { name: 'Biscuits Pack', unit: 'U', cost: 700, markup: 1.45 },
  { name: 'Juice 1L', unit: 'U', cost: 1600, markup: 1.35 },
  { name: 'Phone Airtime Card 1000', unit: 'U', cost: 950, markup: 1.05 },
  { name: 'Charcoal Bag', unit: 'U', cost: 14000, markup: 1.15 },
  { name: 'Candles (6)', unit: 'U', cost: 900, markup: 1.4 },
  { name: 'Matches (10)', unit: 'U', cost: 500, markup: 1.4 },
  { name: 'Baby Diapers', unit: 'U', cost: 9000, markup: 1.2 },
  { name: 'Lotion 400ml', unit: 'U', cost: 3500, markup: 1.3 },
];

const CUSTOMERS = [
  'ABC Ltd',
  'Walk-in customer',
  'Kigali Hotel',
  'Umubano Bar',
  'Nyamirambo Café',
  'Remera Pharmacy',
  'Walk-in customer',
  'Gikondo School',
];
const SUPPLIERS = [
  'Kivu Suppliers',
  'Inyange Industries',
  'Bralirwa',
  'Sulfo Rwanda',
  'Kigali Wholesale',
  'Azam Rwanda',
];
const EXPENSES: { description: string; min: number; max: number; chance: number }[] = [
  { description: 'Transport', min: 5_000, max: 30_000, chance: 0.35 },
  { description: 'Electricity (Cash Power)', min: 20_000, max: 60_000, chance: 0.08 },
  { description: 'Water bill', min: 8_000, max: 25_000, chance: 0.05 },
  { description: 'Cleaning supplies', min: 4_000, max: 15_000, chance: 0.1 },
  { description: 'Internet bundle', min: 15_000, max: 30_000, chance: 0.05 },
];

/** Small deterministic PRNG (mulberry32), seeded from a string. */
function random(seed: string) {
  let state = [...seed].reduce(
    (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 2654435761) >>> 0,
    1779033703,
  );
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T,
  };
}

/** Rounds to the nearest 100 RWF. */
const round100 = (value: number) => new Decimal(Math.round(value / 100) * 100);

/** An instant on a Kigali day at hh:mm. */
const at = (isoDate: string, hour: number, minute: number) =>
  new Date(kigaliDayStart(isoDate).getTime() + (hour * 60 + minute) * 60_000);

export async function seedDemoBusiness(
  db: PrismaClient,
  target: { companyId: string; branchId: string },
  options: { reset?: boolean; now?: Date } = {},
): Promise<'seeded' | 'skipped'> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Demo business data is for development only');
  const { companyId, branchId } = target;
  const where = { branchId };

  if (options.reset) {
    await db.$transaction([
      db.dashboardSale.deleteMany({ where }),
      db.purchase.deleteMany({ where }),
      db.expense.deleteMany({ where }),
      db.branchStockItem.deleteMany({ where }),
      db.cashAccount.deleteMany({ where }),
    ]);
  } else if ((await db.dashboardSale.count({ where })) > 0) {
    return 'skipped';
  }

  const now = options.now ?? new Date();
  const rng = random(branchId);
  const scale = 0.8 + rng.next() * 0.5; // each branch has its own size

  const items = ITEMS.map((item, i) => {
    const reorderLevel = rng.int(10, 40);
    const roll = rng.next();
    // ~8 % out of stock, ~15 % low, the rest healthy.
    const quantity =
      roll < 0.08
        ? 0
        : roll < 0.23
          ? rng.int(1, reorderLevel)
          : rng.int(reorderLevel + 5, reorderLevel * 8);
    return {
      companyId,
      branchId,
      code: `DEMO${String(i + 1).padStart(4, '0')}`,
      name: item.name,
      unit: item.unit,
      costPrice: money(item.cost),
      salePrice: round100(item.cost * item.markup),
      quantity: new Decimal(quantity),
      reorderLevel: new Decimal(reorderLevel),
    };
  });

  const cashAccounts = [
    {
      companyId,
      branchId,
      name: 'Cash drawer',
      kind: 'CASH',
      balance: round100(rng.int(1_500_000, 3_000_000) * scale),
    },
    {
      companyId,
      branchId,
      name: 'Bank of Kigali',
      kind: 'BANK',
      balance: round100(rng.int(3_500_000, 6_000_000) * scale),
    },
    {
      companyId,
      branchId,
      name: 'MTN MoMo merchant',
      kind: 'BANK',
      balance: round100(rng.int(400_000, 1_200_000) * scale),
    },
  ];

  const sales: {
    companyId: string;
    branchId: string;
    invoiceNo: string;
    customerName: string;
    totalAmount: Decimal;
    costAmount: Decimal;
    issuedAt: Date;
  }[] = [];
  const purchases: {
    companyId: string;
    branchId: string;
    purchaseNo: string;
    supplierName: string;
    totalAmount: Decimal;
    purchasedAt: Date;
  }[] = [];
  const expenses: {
    companyId: string;
    branchId: string;
    expenseNo: string;
    description: string;
    amount: Decimal;
    spentAt: Date;
  }[] = [];

  const today = toKigaliIsoDate(now);
  const thisMonth = kigaliMonthRange(now);
  const firstDay = kigaliMonthRange(kigaliDayStart(addDaysIso(thisMonth.from, -1))).from;
  let invoiceNo = 5000;
  let purchaseNo = 1000;
  let expenseNo = 0;

  for (let day = firstDay, index = 0; day <= today; day = addDaysIso(day, 1), index += 1) {
    // Business grows slowly over the two months, with a weekend bump.
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const trend = (1 + index / 90) * (weekday === 5 || weekday === 6 ? 1.25 : 1) * scale;

    const count = rng.int(2, 5);
    for (let s = 0; s < count; s += 1) {
      const issuedAt = at(day, rng.int(8, 19), rng.int(0, 59));
      if (issuedAt > now) continue;
      const total = round100(rng.int(40_000, 160_000) * trend);
      invoiceNo += 1;
      sales.push({
        companyId,
        branchId,
        invoiceNo: `INV-${invoiceNo}`,
        customerName: rng.pick(CUSTOMERS),
        totalAmount: total,
        costAmount: money(total.times(0.55 + rng.next() * 0.1)),
        issuedAt,
      });
    }

    if (rng.next() < 0.6) {
      const purchasedAt = at(day, rng.int(7, 11), rng.int(0, 59));
      if (purchasedAt <= now) {
        purchaseNo += 1;
        purchases.push({
          companyId,
          branchId,
          purchaseNo: `PO-${purchaseNo}`,
          supplierName: rng.pick(SUPPLIERS),
          totalAmount: round100(rng.int(120_000, 420_000) * trend),
          purchasedAt,
        });
      }
    }

    const monthDay = Number(day.slice(8, 10));
    const dayExpenses = EXPENSES.filter((e) => rng.next() < e.chance).map((e) => ({
      description: e.description,
      amount: rng.int(e.min, e.max),
    }));
    if (monthDay === 1) dayExpenses.push({ description: 'Office Rent', amount: 450_000 });
    if (monthDay === 28) dayExpenses.push({ description: 'Staff salaries', amount: 900_000 });
    for (const expense of dayExpenses) {
      const spentAt = at(day, rng.int(9, 17), rng.int(0, 59));
      if (spentAt > now) continue;
      expenseNo += 1;
      expenses.push({
        companyId,
        branchId,
        expenseNo: `EXP-${String(expenseNo).padStart(3, '0')}`,
        description: expense.description,
        amount: round100(expense.amount * scale),
        spentAt,
      });
    }
  }

  await db.$transaction([
    db.branchStockItem.createMany({ data: items }),
    db.cashAccount.createMany({ data: cashAccounts }),
    db.dashboardSale.createMany({ data: sales }),
    db.purchase.createMany({ data: purchases }),
    db.expense.createMany({ data: expenses }),
  ]);
  return 'seeded';
}
