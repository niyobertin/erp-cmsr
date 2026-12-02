import { Prisma, type Branch, type Company } from '@prisma/client';
import {
  ADMIN_ROLE_NAME,
  type BranchDto,
  type CompanyDto,
  type createBranchSchema,
  type createCompanySchema,
  type createOrganisationSchema,
  type updateBranchSchema,
  type updateCompanySchema,
} from '@cmsr/shared';
import type { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, type TenantContext } from '../../lib/tenant.js';
import { ensureCompanyRoles } from '../roles/roles.seed.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.default.js';

export type ServiceContext = TenantContext;

type CreateCompany = z.output<typeof createCompanySchema>;
type UpdateCompany = z.output<typeof updateCompanySchema>;
type CreateBranch = z.output<typeof createBranchSchema>;
type UpdateBranch = z.output<typeof updateBranchSchema>;

/** The HQ branch always has bhfId "00" (RRA); the database enforces one HQ per company. */
export const HQ_BHF_ID = '00';

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function companyDto(company: Company & { _count: { branches: number } }): CompanyDto {
  return {
    id: company.id,
    tin: company.tin,
    legalName: company.legalName,
    tradeName: company.tradeName,
    addressLine1: company.addressLine1,
    addressLine2: company.addressLine2,
    addressLine3: company.addressLine3,
    phone: company.phone,
    email: company.email,
    vatRegistered: company.vatRegistered,
    currency: company.currency,
    branchCount: company._count.branches,
    createdAt: company.createdAt.toISOString(),
    updatedAt: company.updatedAt.toISOString(),
  };
}

function branchDto(branch: Branch & { _count: { devices: number } }): BranchDto {
  return {
    id: branch.id,
    companyId: branch.companyId,
    bhfId: branch.bhfId,
    name: branch.name,
    isHq: branch.isHq,
    province: branch.province,
    district: branch.district,
    sector: branch.sector,
    location: branch.location,
    managerName: branch.managerName,
    managerTel: branch.managerTel,
    managerEmail: branch.managerEmail,
    topMessage: branch.topMessage,
    bottomMessage: branch.bottomMessage,
    active: branch.active,
    deviceCount: branch._count.devices,
    rraSyncedAt: branch.rraSyncedAt?.toISOString() ?? null,
    rraStatusCode: branch.rraStatusCode,
    rraMismatch: branch.rraMismatch,
    createdAt: branch.createdAt.toISOString(),
    updatedAt: branch.updatedAt.toISOString(),
  };
}

/** Audit snapshot: the business fields only (no timestamps or counts). */
function snapshot<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const { createdAt: _createdAt, updatedAt: _updatedAt, _count, ...rest } = row;
  return rest;
}

const withBranchCount = { _count: { select: { branches: true } } } as const;
const withDeviceCount = { _count: { select: { devices: true } } } as const;

/* ---------- Companies ---------- */

/** A user belongs to exactly one company: the list holds only the caller's company (or nothing yet). */
export async function listCompanies(ctx: ServiceContext): Promise<CompanyDto[]> {
  const companies = await prisma.company.findMany({ where: { id: companyFilter(ctx) }, include: withBranchCount, orderBy: { legalName: 'asc' } });
  return companies.map(companyDto);
}

/** Any id other than the caller's company answers 404 COMPANY_NOT_FOUND. */
function assertOwnCompany(id: string, ctx: ServiceContext): void {
  if (id !== ctx.companyId) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found');
}

export async function getCompany(id: string, ctx: ServiceContext): Promise<CompanyDto> {
  assertOwnCompany(id, ctx);
  const company = await prisma.company.findUnique({ where: { id }, include: withBranchCount });
  if (!company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found');
  return companyDto(company);
}

/**
 * First-run setup wizard: creates the caller's company. A user belongs to one company, so only a user
 * with no company yet may do this; the caller joins the new company, which gets its own copy of the
 * default roles, and a caller holding a default-role template moves to the company's copy of it.
 */
export async function createCompany(input: CreateCompany, ctx: ServiceContext): Promise<CompanyDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: ctx.userId }, include: { role: true } });
      if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      if (user.companyId !== null) {
        throw new AppError(409, 'ORGANISATION_EXISTS', 'Your account already belongs to an organisation');
      }
      const company = await tx.company.create({ data: input, include: withBranchCount });
      const roles = await ensureCompanyRoles(tx, company.id);
      const template = user.role && user.role.companyId === null && user.role.isSystem ? user.role.name : null;
      const roleId = template && template in roles ? roles[template as keyof typeof roles] : user.roleId;
      await tx.user.update({ where: { id: user.id }, data: { companyId: company.id, roleId } });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Company',
        entityId: company.id,
        after: snapshot(company),
        ip: ctx.ip,
      });
      return companyDto(company);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, 'COMPANY_TIN_TAKEN', 'A company with this TIN already exists');
    throw error;
  }
}

export async function updateCompany(id: string, input: UpdateCompany, ctx: ServiceContext): Promise<CompanyDto> {
  assertOwnCompany(id, ctx);
  return prisma.$transaction(async (tx) => {
    const before = await tx.company.findUnique({ where: { id }, include: withBranchCount });
    if (!before) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found');
    const after = await tx.company.update({
      where: { id },
      data: {
        ...input,
        addressLine2: input.addressLine2 ?? null,
        addressLine3: input.addressLine3 ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
      },
      include: withBranchCount,
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Company',
      entityId: id,
      before: snapshot(before),
      after: snapshot(after),
      ip: ctx.ip,
    });
    return companyDto(after);
  });
}

/* ---------- Branches ---------- */

export async function listBranches(companyId: string, ctx: ServiceContext): Promise<BranchDto[]> {
  assertOwnCompany(companyId, ctx);
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found');
  const branches = await prisma.branch.findMany({ where: { companyId }, include: withDeviceCount, orderBy: { bhfId: 'asc' } });
  return branches.map(branchDto);
}

/**
 * Creates a branch. The first branch of a company must be the HQ ("00"). When the signed-in user is not
 * assigned to any existing branch (first-run setup), they are assigned to the new branch so they can work in it.
 */
export async function createBranch(companyId: string, input: CreateBranch, ctx: ServiceContext): Promise<BranchDto> {
  assertOwnCompany(companyId, ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId }, include: withBranchCount });
      if (!company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found');
      const isHq = input.bhfId === HQ_BHF_ID;
      if (company._count.branches === 0 && !isHq) {
        throw new AppError(422, 'HQ_BRANCH_REQUIRED', `Create the head-office branch (Branch ID ${HQ_BHF_ID}) first`);
      }

      const branch = await tx.branch.create({ data: { ...input, companyId, isHq }, include: withDeviceCount });
      await ensureDefaultWarehouse(tx, branch);
      // Assignments to branches that do not exist (yet) do not count: the user still has nowhere to work.
      const assigned = await tx.userBranch.findMany({ where: { userId: ctx.userId }, select: { branchId: true } });
      const working = await tx.branch.count({ where: { id: { in: assigned.map((row) => row.branchId) }, companyId } });
      if (working === 0) await tx.userBranch.create({ data: { userId: ctx.userId, branchId: branch.id } });

      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Branch',
        entityId: branch.id,
        after: snapshot(branch),
        ip: ctx.ip,
      });
      return branchDto(branch);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, 'BRANCH_ID_TAKEN', 'This company already has a branch with this Branch ID');
    throw error;
  }
}

export async function updateBranch(id: string, input: UpdateBranch, ctx: ServiceContext): Promise<BranchDto> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.branch.findFirst({ where: { id, companyId: companyFilter(ctx) }, include: withDeviceCount });
    if (!before) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
    if (before.isHq && !input.active) {
      throw new AppError(422, 'HQ_BRANCH_REQUIRED', 'The head-office branch cannot be deactivated');
    }
    const after = await tx.branch.update({
      where: { id },
      data: {
        name: input.name,
        province: input.province ?? null,
        district: input.district ?? null,
        sector: input.sector ?? null,
        location: input.location ?? null,
        managerName: input.managerName ?? null,
        managerTel: input.managerTel ?? null,
        managerEmail: input.managerEmail ?? null,
        topMessage: input.topMessage ?? null,
        bottomMessage: input.bottomMessage ?? null,
        active: input.active,
      },
      include: withDeviceCount,
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Branch',
      entityId: id,
      before: snapshot(before),
      after: snapshot(after),
      ip: ctx.ip,
    });
    return branchDto(after);
  });
}

/* ---------- First organisation of a self-registered user ---------- */

type CreateOrganisation = z.output<typeof createOrganisationSchema>;

/**
 * After self sign-up a user has no role and no branch. This creates their company and its head-office
 * branch ("00"), assigns them to it and gives them the Admin role, all in one transaction.
 * Only users with no role and no working branch may do this; everyone else uses the setup wizard.
 */
export async function createOrganisation(
  input: CreateOrganisation,
  ctx: ServiceContext,
): Promise<{ company: CompanyDto; branch: BranchDto }> {
  const { branchName, ...companyInput } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: ctx.userId }, include: { branches: true } });
      if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      const working = await tx.branch.count({ where: { id: { in: user.branches.map((row) => row.branchId) } } });
      if (user.companyId !== null || user.roleId !== null || working > 0) {
        throw new AppError(409, 'ORGANISATION_EXISTS', 'Your account already belongs to an organisation');
      }
      const company = await tx.company.create({ data: companyInput, include: withBranchCount });
      const roles = await ensureCompanyRoles(tx, company.id);
      const adminRole = { id: roles[ADMIN_ROLE_NAME], name: ADMIN_ROLE_NAME };
      const branch = await tx.branch.create({
        data: { companyId: company.id, bhfId: HQ_BHF_ID, name: branchName, isHq: true },
        include: withDeviceCount,
      });
      await ensureDefaultWarehouse(tx, branch);
      await tx.userBranch.deleteMany({ where: { userId: user.id } });
      await tx.userBranch.create({ data: { userId: user.id, branchId: branch.id } });
      await tx.user.update({ where: { id: user.id }, data: { roleId: adminRole.id, companyId: company.id } });

      const audit = { userId: ctx.userId, action: 'CREATE' as const, ip: ctx.ip };
      await auditService.record(tx, { ...audit, entity: 'Company', entityId: company.id, after: snapshot(company) });
      await auditService.record(tx, { ...audit, entity: 'Branch', entityId: branch.id, after: snapshot(branch) });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'User',
        entityId: user.id,
        before: { roleId: null, branchIds: [] },
        after: { roleId: adminRole.id, roleName: adminRole.name, branchIds: [branch.id] },
        reason: 'ORGANISATION_CREATED',
        ip: ctx.ip,
      });
      return { company: companyDto({ ...company, _count: { branches: 1 } }), branch: branchDto(branch) };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, 'COMPANY_TIN_TAKEN', 'A company with this TIN already exists');
    throw error;
  }
}
