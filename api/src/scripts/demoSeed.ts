import type { PrismaClient } from '@prisma/client';
import type { SystemRoleName } from '@cmsr/shared';
import { hashPassword } from '../lib/authService.js';
import { ensureCompanyRoles } from '../modules/roles/roles.seed.js';
import { ensureDefaultWarehouse } from '../modules/stock/warehouses.default.js';

/**
 * Development demo data (`pnpm db:seed:demo`). NEVER for production: the credentials below are
 * public (docs/dev/seed-credentials.md). Every run resets the demo users to these credentials,
 * so the documented logins always work. Business rows are created once and then left alone.
 */

/** Default password of every demo user; override with SEED_DEMO_PASSWORD. */
export const DEMO_PASSWORD = 'Demo@2026';

export const DEMO_USERS: { username: string; fullName: string; role: SystemRoleName; pin: string; branches: ('00' | '01')[] }[] = [
  { username: 'admin', fullName: 'Aline Admin', role: 'Admin', pin: '1111', branches: ['00', '01'] },
  { username: 'manager', fullName: 'Moses Manager', role: 'Manager', pin: '2222', branches: ['00', '01'] },
  { username: 'cashier', fullName: 'Claire Cashier', role: 'Cashier', pin: '3333', branches: ['00'] },
  { username: 'stockkeeper', fullName: 'Samuel StockKeeper', role: 'StockKeeper', pin: '4444', branches: ['00'] },
  { username: 'accountant', fullName: 'Agnes Accountant', role: 'Accountant', pin: '5555', branches: ['00'] },
  { username: 'auditor', fullName: 'Eric Auditor', role: 'Auditor', pin: '6666', branches: ['00', '01'] },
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
  { bhfId: '00', name: 'Head office', isHq: true, province: 'KIGALI CITY', district: 'GASABO', sector: 'REMERA', topMessage: 'Murakaza neza' },
  { bhfId: '01', name: 'Kimironko shop', isHq: false, province: 'KIGALI CITY', district: 'GASABO', sector: 'KIMIRONKO', topMessage: 'Welcome' },
] as const;

export async function seedDemo(
  db: PrismaClient,
  options: { password?: string; vsdcBaseUrl?: string } = {},
): Promise<{ users: string[]; companyId: string }> {
  if (process.env.NODE_ENV === 'production') throw new Error('The demo seed is for development only');
  const password = options.password ?? DEMO_PASSWORD;

  const company = await db.company.upsert({ where: { tin: DEMO_COMPANY.tin }, create: DEMO_COMPANY, update: {} });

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
    create: { branchId: hqId, deviceSerial: 'dvcv1130', vsdcBaseUrl: options.vsdcBaseUrl ?? 'http://localhost:8089', environment: 'TEST' },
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
