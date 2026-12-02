import type { PrismaClient } from '@prisma/client';
import { CODE_CLASSES, CODE_CLASS_LABELS, type SystemRoleName } from '@cmsr/shared';
import { hashPassword } from '../lib/authService.js';
import { generate as generateItemCode } from '../modules/items/itemCode.service.js';
import { ensureCompanyRoles } from '../modules/roles/roles.seed.js';
import { seedTaxRates } from '../modules/settings/settings.seed.js';
import { ensureDefaultWarehouse } from '../modules/stock/warehouses.default.js';

/**
 * Development demo data (`pnpm db:seed:demo`). NEVER for production: the credentials below are
 * public (docs/dev/seed-credentials.md). Every run resets the demo users to these credentials,
 * so the documented logins always work. Business rows are created once and then left alone.
 */

/** Default password of every demo user; override with SEED_DEMO_PASSWORD. */
export const DEMO_PASSWORD = 'Demo@2026';
export const DEMO_ITEM_CLASS = '5059690800';

export const DEMO_USERS: {
  username: string;
  fullName: string;
  role: SystemRoleName;
  pin: string;
  branches: ('00' | '01')[];
}[] = [
  {
    username: 'admin',
    fullName: 'Aline Admin',
    role: 'Admin',
    pin: '1111',
    branches: ['00', '01'],
  },
  {
    username: 'manager',
    fullName: 'Moses Manager',
    role: 'Manager',
    pin: '2222',
    branches: ['00', '01'],
  },
  {
    username: 'cashier',
    fullName: 'Claire Cashier',
    role: 'Cashier',
    pin: '3333',
    branches: ['00'],
  },
  {
    username: 'stockkeeper',
    fullName: 'Samuel StockKeeper',
    role: 'StockKeeper',
    pin: '4444',
    branches: ['00'],
  },
  {
    username: 'accountant',
    fullName: 'Agnes Accountant',
    role: 'Accountant',
    pin: '5555',
    branches: ['00'],
  },
  {
    username: 'auditor',
    fullName: 'Eric Auditor',
    role: 'Auditor',
    pin: '6666',
    branches: ['00', '01'],
  },
];

/** Spec sample identity (AGENTS.md §6): works with the VSDC mock, never with a real VSDC. */
export const DEMO_COMPANY = {
  tin: '999991130',
  legalName: 'DEMO SHOP LTD',
  tradeName: 'Demo Shop',
  addressLine1: 'KN 5 St.',
  addressLine2: 'Gasabo, Remera',
  addressLine3: 'Kigali, Rwanda',
  phone: '0780000000',
  email: 'demo@example.rw',
};

const DEMO_BRANCHES = [
  {
    bhfId: '00',
    name: 'Head office',
    isHq: true,
    province: 'KIGALI CITY',
    district: 'GASABO',
    sector: 'REMERA',
    topMessage: 'Murakaza neza',
  },
  {
    bhfId: '01',
    name: 'Kimironko shop',
    isHq: false,
    province: 'KIGALI CITY',
    district: 'GASABO',
    sector: 'KIMIRONKO',
    topMessage: 'Welcome',
  },
] as const;

const DEMO_RRA_CODES: { cls: string; cd: string; name: string }[] = [
  ...(['A', 'B', 'C', 'D'] as const).map((cd) => ({
    cls: CODE_CLASSES.TAX_TYPE,
    cd,
    name: cd === 'B' ? 'B-18.00%' : cd,
  })),
  { cls: CODE_CLASSES.COUNTRY, cd: 'RW', name: 'Rwanda' },
  { cls: CODE_CLASSES.QUANTITY_UNIT, cd: 'U', name: 'Pieces' },
  { cls: CODE_CLASSES.PACKAGING_UNIT, cd: 'NT', name: 'Net' },
  ...['01', '02', '03', '04', '05', '06', '07'].map((cd) => ({
    cls: CODE_CLASSES.PAYMENT_METHOD,
    cd,
    name: cd === '01' ? 'Cash' : `Payment ${cd}`,
  })),
  ...['06', '11'].map((cd) => ({
    cls: CODE_CLASSES.STOCK_IO_TYPE,
    cd,
    name: cd === '06' ? 'Stock in' : 'Sale',
  })),
];

async function seedDemoRraData(db: PrismaClient): Promise<void> {
  const classes = [...new Set(DEMO_RRA_CODES.map((code) => code.cls))];
  for (const cls of classes) {
    await db.codeClass.upsert({
      where: { cls },
      create: { cls, name: CODE_CLASS_LABELS[cls as keyof typeof CODE_CLASS_LABELS] },
      update: {},
    });
  }
  for (const code of DEMO_RRA_CODES) {
    await db.code.upsert({
      where: { cls_cd: { cls: code.cls, cd: code.cd } },
      create: { ...code, active: true },
      update: { active: true },
    });
  }
  await db.itemClass.upsert({
    where: { code: DEMO_ITEM_CLASS },
    create: { code: DEMO_ITEM_CLASS, name: 'Demo general merchandise', level: 4, taxTyCd: 'B' },
    update: { active: true },
  });
  await seedTaxRates(db);
}

async function seedDemoProduct(db: PrismaClient, companyId: string): Promise<void> {
  const existing = await db.item.findFirst({
    where: { companyId, name: 'Demo Product' },
    select: { id: true },
  });
  if (existing) return;
  await db.$transaction(async (tx) => {
    const itemCd = await generateItemCode(tx, companyId, {
      originCountry: 'RW',
      itemTyCd: 'FINISHED_PRODUCT',
      pkgUnitCd: 'NT',
      qtyUnitCd: 'U',
    });
    await tx.item.create({
      data: {
        companyId,
        itemCd,
        itemClsCd: DEMO_ITEM_CLASS,
        itemTyCd: 'FINISHED_PRODUCT',
        name: 'Demo Product',
        standardName: 'Demo Product',
        originCountry: 'RW',
        pkgUnitCd: 'NT',
        qtyUnitCd: 'U',
        taxTyCd: 'B',
        barcode: 'DEMO-0001',
        defaultPrice: '1000.00',
        costPrice: '700.00',
      },
    });
  });
}

export async function seedDemo(
  db: PrismaClient,
  options: { password?: string; vsdcBaseUrl?: string } = {},
): Promise<{ users: string[]; companyId: string }> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('The demo seed is for development only');
  const password = options.password ?? DEMO_PASSWORD;

  const company = await db.company.upsert({
    where: { tin: DEMO_COMPANY.tin },
    create: DEMO_COMPANY,
    update: {},
  });
  await seedDemoRraData(db);
  await seedDemoProduct(db, company.id);

  const branchIds: Record<string, string> = {};
  for (const branch of DEMO_BRANCHES) {
    const row = await db.branch.upsert({
      where: { companyId_bhfId: { companyId: company.id, bhfId: branch.bhfId } },
      create: { ...branch, companyId: company.id },
      update: {},
    });
    branchIds[branch.bhfId] = row.id;
    await ensureDefaultWarehouse(db, row);
  }

  // One device on the head office, ready to initialize against the mock VSDC.
  const hqId = branchIds['00']!;
  await db.device.upsert({
    where: { branchId_deviceSerial: { branchId: hqId, deviceSerial: 'dvcv1130' } },
    create: {
      branchId: hqId,
      deviceSerial: 'dvcv1130',
      vsdcBaseUrl: options.vsdcBaseUrl ?? 'http://localhost:8089',
      environment: 'TEST',
    },
    update: {},
  });

  const passwordHash = await hashPassword(password);
  const roles = await ensureCompanyRoles(db, company.id);
  for (const demo of DEMO_USERS) {
    const credentials = {
      companyId: company.id,
      fullName: demo.fullName,
      passwordHash,
      posPinHash: await hashPassword(demo.pin),
      roleId: roles[demo.role],
      active: true,
      failedLogins: 0,
      lockedUntil: null,
    };
    const user = await db.user.upsert({
      where: { username: demo.username },
      create: { username: demo.username, ...credentials },
      update: credentials,
    });
    await db.userBranch.createMany({
      data: demo.branches.map((bhfId) => ({ userId: user.id, branchId: branchIds[bhfId]! })),
      skipDuplicates: true,
    });
  }

  return { users: DEMO_USERS.map((user) => user.username), companyId: company.id };
}
