import { Prisma } from '@prisma/client';
import {
  ADMIN_ROLE_NAME,
  PERMISSION_CODES,
  PERMISSION_DESCRIPTIONS,
  permissionArea,
  type CreateRoleInput,
  type PermissionDto,
  type RoleDto,
  type UpdateRoleInput,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { invalidateRolePermissions } from '../../lib/permissionCache.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';

/**
 * Roles are per company: each company owns an editable copy of every default role (ensureCompanyRoles)
 * plus its custom roles. Role names are unique within a company. Roles of another company answer 404.
 */
export type ServiceContext = TenantContext;

const roleInclude = {
  permissions: { select: { permissionCode: true }, orderBy: { permissionCode: 'asc' } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleInclude;

type RoleRow = Prisma.RoleGetPayload<{ include: typeof roleInclude }>;

function toDto(role: RoleRow): RoleDto {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    permissions: role.permissions.map((row) => row.permissionCode),
    userCount: role._count.users,
  };
}

/** Snapshot stored in the audit log as before/after. */
function snapshot(role: RoleRow) {
  return { name: role.name, description: role.description, permissions: role.permissions.map((row) => row.permissionCode) };
}

function nameTaken(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function listRoles(ctx: ServiceContext): Promise<RoleDto[]> {
  const roles = await prisma.role.findMany({ where: { companyId: companyFilter(ctx) }, include: roleInclude, orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] });
  return roles.map(toDto);
}

export function listPermissions(): PermissionDto[] {
  return PERMISSION_CODES.map((code) => ({ code, description: PERMISSION_DESCRIPTIONS[code], area: permissionArea(code) }));
}

export async function createRole(input: CreateRoleInput, ctx: ServiceContext): Promise<RoleDto> {
  const companyId = requireCompany(ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          companyId,
          name: input.name,
          description: input.description,
          permissions: { createMany: { data: input.permissions.map((permissionCode) => ({ permissionCode })) } },
        },
        include: roleInclude,
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Role',
        entityId: role.id,
        after: snapshot(role),
        ip: ctx.ip,
      });
      return toDto(role);
    });
  } catch (error) {
    if (nameTaken(error)) throw new AppError(409, 'ROLE_NAME_TAKEN', 'A role with this name already exists');
    throw error;
  }
}

export async function updateRole(id: string, input: UpdateRoleInput, ctx: ServiceContext): Promise<RoleDto> {
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.role.findFirst({ where: { id, companyId: companyFilter(ctx) }, include: roleInclude });
      if (!before) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found');
      if (before.name === ADMIN_ROLE_NAME) {
        throw new AppError(409, 'ROLE_LOCKED', 'The Admin role always has every permission and cannot be changed');
      }
      if (before.isSystem && input.name !== undefined && input.name !== before.name) {
        throw new AppError(409, 'SYSTEM_ROLE_RENAME', 'Default roles cannot be renamed');
      }

      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      const after = await tx.role.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description,
          permissions: { createMany: { data: input.permissions.map((permissionCode) => ({ permissionCode })) } },
        },
        include: roleInclude,
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Role',
        entityId: id,
        before: snapshot(before),
        after: snapshot(after),
        ip: ctx.ip,
      });
      return toDto(after);
    });
    invalidateRolePermissions(id);
    return updated;
  } catch (error) {
    if (nameTaken(error)) throw new AppError(409, 'ROLE_NAME_TAKEN', 'A role with this name already exists');
    throw error;
  }
}
