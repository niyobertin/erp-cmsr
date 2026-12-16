import { randomUUID } from 'node:crypto';
import type { SystemRoleName } from '@cmsr/shared';
import { accessPayloadFor, signAccessToken } from '../lib/authService.js';
import { prisma } from '../lib/prisma.js';
import { ensureCompanyRoles } from '../modules/roles/roles.seed.js';

/**
 * Creates a user with the given role (and branches) directly in the test DB and returns a valid access token.
 * With companyId the user belongs to that company and a role name resolves to the company's copy of the
 * default role; without it (and without existing branches to take it from) the user has no company yet
 * and holds the global default-role template.
 */
export async function createTestUser(
  options: { role?: SystemRoleName | null; roleId?: string; branchIds?: string[]; companyId?: string } = {},
) {
  // Like the migration backfill: without an explicit company, the user joins the company of their branches.
  const branch = options.branchIds?.length
    ? await prisma.branch.findFirst({ where: { id: { in: options.branchIds } }, select: { companyId: true } })
    : null;
  const companyId = options.companyId ?? branch?.companyId ?? null;
  let roleId = options.roleId ?? null;
  if (!roleId && options.role) {
    roleId = companyId
      ? (await ensureCompanyRoles(prisma, companyId))[options.role]
      : (await prisma.role.findFirstOrThrow({ where: { name: options.role, companyId: null } })).id;
  }
  const user = await prisma.user.create({
    data: {
      username: `test-${randomUUID()}`,
      passwordHash: 'not-used-in-these-tests',
      roleId,
      companyId,
      branches: { createMany: { data: (options.branchIds ?? []).map((branchId) => ({ branchId })) } },
    },
  });
  const token = signAccessToken(await accessPayloadFor(user));
  return { user, token, auth: { authorization: `Bearer ${token}` } };
}

/** A 9-digit TIN unique enough for one test run. */
export const uniqueTin = () => String(Math.floor(100_000_000 + Math.random() * 899_999_999));

/**
 * A company with its HQ branch ("00"), its copy of the default roles, and an Admin assigned to the HQ.
 * Use it to test that a company only sees and changes its own data.
 */
export async function createTestCompany(name = 'TEST CO LTD') {
  const company = await prisma.company.create({
    data: { tin: uniqueTin(), legalName: name, tradeName: name, addressLine1: 'KN 1 St.', addressLine2: 'Kigali' },
  });
  const hq = await prisma.branch.create({ data: { companyId: company.id, bhfId: '00', name: `${name} HQ`, isHq: true } });
  // Most tests are not about the buyer: they sell without a mobile number. clientRules.test.ts and the
  // certification run remove this and use the default (required, RRA #35).
  await prisma.appSetting.create({ data: { companyId: company.id, key: 'requireClientMobile', value: false } });
  const roles = await ensureCompanyRoles(prisma, company.id);
  const admin = await createTestUser({ roleId: roles.Admin, companyId: company.id, branchIds: [hq.id] });
  return { company, hq, roles, admin };
}
