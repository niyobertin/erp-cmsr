import { z } from 'zod';
export declare const permissionCodeSchema: z.ZodEnum<[import("./permissions.js").PermissionCode, ...import("./permissions.js").PermissionCode[]]>;
export declare const roleNameSchema: z.ZodString;
export declare const createRoleSchema: z.ZodObject<{
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    permissions: z.ZodEffects<z.ZodArray<z.ZodEnum<[import("./permissions.js").PermissionCode, ...import("./permissions.js").PermissionCode[]]>, "many">, import("./permissions.js").PermissionCode[], import("./permissions.js").PermissionCode[]>;
}, "strip", z.ZodTypeAny, {
    permissions: import("./permissions.js").PermissionCode[];
    name: string;
    description?: string | undefined;
}, {
    permissions: import("./permissions.js").PermissionCode[];
    name: string;
    description?: string | undefined;
}>;
export declare const updateRoleSchema: z.ZodObject<{
    name: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    permissions: z.ZodEffects<z.ZodArray<z.ZodEnum<[import("./permissions.js").PermissionCode, ...import("./permissions.js").PermissionCode[]]>, "many">, import("./permissions.js").PermissionCode[], import("./permissions.js").PermissionCode[]>;
}, "strip", z.ZodTypeAny, {
    permissions: import("./permissions.js").PermissionCode[];
    name?: string | undefined;
    description?: string | undefined;
}, {
    permissions: import("./permissions.js").PermissionCode[];
    name?: string | undefined;
    description?: string | undefined;
}>;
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
export type PermissionDto = {
    code: string;
    description: string;
    area: string;
};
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
export type AssignedBranchDto = {
    id: string;
    name: string | null;
    bhfId: string | null;
};
