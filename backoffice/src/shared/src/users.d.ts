import { z } from 'zod';
import type { AssignedBranchDto } from './roles.js';
/** User management schemas (CMSR-24), shared by the API and the back office. */
/**
 * The username is sent to RRA as `userId` (/branches/saveBrancheUsers), which holds at most 20
 * characters. It is stored lower-case so sign-in is case-insensitive.
 */
export declare const USERNAME_MAX = 20;
export declare const usernameSchema: z.ZodString;
export declare const passwordSchema: z.ZodString;
export declare const pinValueSchema: z.ZodString;
export declare const createUserSchema: z.ZodObject<{
    username: z.ZodString;
    fullName: z.ZodString;
    phone: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    email: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    password: z.ZodString;
    pin: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    roleId: z.ZodString;
    branchIds: z.ZodEffects<z.ZodArray<z.ZodString, "many">, string[], string[]>;
}, "strip", z.ZodTypeAny, {
    username: string;
    fullName: string;
    password: string;
    roleId: string;
    branchIds: string[];
    phone?: string | undefined;
    email?: string | undefined;
    pin?: string | undefined;
}, {
    username: string;
    fullName: string;
    password: string;
    roleId: string;
    branchIds: string[];
    phone?: string | undefined;
    email?: string | undefined;
    pin?: string | undefined;
}>;
/** The username is fixed after creation; passwords and PINs have their own endpoints. */
export declare const updateUserSchema: z.ZodObject<{
    fullName: z.ZodString;
    phone: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    email: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    roleId: z.ZodString;
    branchIds: z.ZodEffects<z.ZodArray<z.ZodString, "many">, string[], string[]>;
    active: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    active: boolean;
    fullName: string;
    roleId: string;
    branchIds: string[];
    phone?: string | undefined;
    email?: string | undefined;
}, {
    active: boolean;
    fullName: string;
    roleId: string;
    branchIds: string[];
    phone?: string | undefined;
    email?: string | undefined;
}>;
/** The user's own password change (required after an administrator's reset). */
export declare const changePasswordSchema: z.ZodEffects<z.ZodObject<{
    currentPassword: z.ZodString;
    newPassword: z.ZodString;
}, "strip", z.ZodTypeAny, {
    currentPassword: string;
    newPassword: string;
}, {
    currentPassword: string;
    newPassword: string;
}>, {
    currentPassword: string;
    newPassword: string;
}, {
    currentPassword: string;
    newPassword: string;
}>;
/** null removes the PIN (the user can no longer unlock the POS with a PIN). */
export declare const setPinSchema: z.ZodObject<{
    pin: z.ZodNullable<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    pin: string | null;
}, {
    pin: string | null;
}>;
export declare const listUsersQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
    /** Matches username, full name, phone or email. `search` is the older name of the same filter. */
    q: z.ZodOptional<z.ZodString>;
    search: z.ZodOptional<z.ZodString>;
    roleId: z.ZodOptional<z.ZodString>;
    active: z.ZodOptional<z.ZodEffects<z.ZodEnum<["true", "false"]>, boolean, "true" | "false">>;
    status: z.ZodOptional<z.ZodEnum<["active", "inactive", "locked"]>>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    search?: string | undefined;
    status?: "active" | "inactive" | "locked" | undefined;
    active?: boolean | undefined;
    roleId?: string | undefined;
    q?: string | undefined;
}, {
    page?: number | undefined;
    search?: string | undefined;
    status?: "active" | "inactive" | "locked" | undefined;
    active?: "true" | "false" | undefined;
    roleId?: string | undefined;
    pageSize?: number | undefined;
    q?: string | undefined;
}>;
export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
export type ListUsersQuery = z.input<typeof listUsersQuerySchema>;
export type UserDto = {
    id: string;
    username: string;
    fullName: string | null;
    phone: string | null;
    email: string | null;
    roleId: string | null;
    roleName: string | null;
    active: boolean;
    /** Must choose a new password at next sign-in (after an administrator's reset). */
    mustChangePassword: boolean;
    /** Backup of the account to RRA (/branches/saveBrancheUsers). */
    rraSync: UserRraSync;
    syncedToRraAt: string | null;
    /** Locked after too many failed sign-ins; null when not locked. */
    lockedUntil: string | null;
    hasPin: boolean;
    branches: AssignedBranchDto[];
    lastLoginAt: string | null;
    createdAt: string;
};
/**
 * SYNCED: every queued message was accepted. PENDING: a message waits in the outbox (or is being
 * retried). FAILED: a message is DEAD (needs a manual retry in the RRA sync queue). NOT_SYNCED:
 * nothing was ever queued, e.g. none of the user's branches has an initialized device.
 */
export declare const USER_RRA_SYNC: readonly ["SYNCED", "PENDING", "FAILED", "NOT_SYNCED"];
export type UserRraSync = (typeof USER_RRA_SYNC)[number];
/** Returned once by POST /users/:id/reset-password; the temporary password is never stored in clear. */
export type ResetPasswordResultDto = {
    user: UserDto;
    temporaryPassword: string;
};
export type UserListDto = {
    data: UserDto[];
    page: number;
    pageSize: number;
    total: number;
};
/** Choices for the user form: every role and every active branch. */
export type UserOptionsDto = {
    roles: {
        id: string;
        name: string;
        isSystem: boolean;
    }[];
    branches: {
        id: string;
        name: string;
        bhfId: string;
        companyName: string;
    }[];
};
