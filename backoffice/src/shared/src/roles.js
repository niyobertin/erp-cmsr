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
//# sourceMappingURL=roles.js.map