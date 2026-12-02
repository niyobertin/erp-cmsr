import { z } from 'zod';
import { PERMISSION_CODES } from './permissions.js';

export const permissionCodeSchema = z.enum(PERMISSION_CODES);

const permissionListSchema = z
  .array(permissionCodeSchema)
  .transform((codes) => [...new Set(codes)].sort());

export const roleNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(50, 'Name must be at most 50 characters')
  .regex(/^[A-Za-z][A-Za-z0-9 _-]*$/, 'Use letters, digits, spaces, "-" or "_"');

export const createRoleSchema = z.object({
  name: roleNameSchema,
  description: z.string().trim().max(200).optional(),
  permissions: permissionListSchema,
});

export const updateRoleSchema = z.object({
  name: roleNameSchema.optional(),
  description: z.string().trim().max(200).optional(),
  permissions: permissionListSchema,
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export type RoleDto = {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
};

export type PermissionDto = { code: string; description: string; area: string };

/** Response of GET /api/v1/auth/me. */
export type CurrentUserDto = {
  id: string;
  username: string;
  fullName: string | null;
  roleId: string | null;
  roleName: string | null;
  permissions: string[];
  branchIds: string[];
  /** The assigned branches with their names; name is null when the branch is not set up yet. */
  branches: AssignedBranchDto[];
  activeBranchId: string;
  /** An administrator reset the password: the user must choose a new one before working. */
  mustChangePassword: boolean;
};

export type AssignedBranchDto = { id: string; name: string | null; bhfId: string | null };
