import { z } from 'zod';
import type { AssignedBranchDto } from './roles.js';

/** User management schemas (CMSR-24), shared by the API and the back office. */

/**
 * The username is sent to RRA as `userId` (/branches/saveBrancheUsers), which holds at most 20
 * characters. It is stored lower-case so sign-in is case-insensitive.
 */
export const USERNAME_MAX = 20;
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters')
  .max(USERNAME_MAX, `Username must be at most ${USERNAME_MAX} characters`)
  .regex(/^[a-z0-9._-]+$/, 'Use letters, digits, ".", "-" or "_"');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(100)
  .regex(/[A-Za-z]/, 'Password needs at least one letter')
  .regex(/\d/, 'Password needs at least one digit');

export const pinValueSchema = z.string().regex(/^\d{4,6}$/, 'PIN must be 4-6 digits');

/** Sent to RRA as `userNm` (mandatory there). */
const fullNameSchema = z.string().trim().min(1, 'Enter the full name').max(100, 'At most 100 characters');

/** Empty string → undefined, so an untouched optional form field is simply absent. */
const blankToUndefined = (value: string | undefined) => (value ? value : undefined);

/** Sent to RRA as `cntc`. Digits with an optional leading +, e.g. 0788000000 or +250788000000. */
const phoneSchema = z
  .string()
  .trim()
  .optional()
  .transform(blankToUndefined)
  .pipe(z.string().regex(/^\+?\d{9,15}$/, 'Enter a phone number of 9-15 digits').optional());

const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform(blankToUndefined)
  .pipe(z.string().max(100).email('Enter a valid email address').optional());

const branchIdsSchema = z
  .array(z.string().uuid())
  .min(1, 'Assign at least one branch')
  .transform((ids) => [...new Set(ids)].sort());

export const createUserSchema = z.object({
  username: usernameSchema,
  fullName: fullNameSchema,
  phone: phoneSchema,
  email: optionalEmailSchema,
  password: passwordSchema,
  pin: z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined))
    .pipe(pinValueSchema.optional()),
  roleId: z.string().uuid('Choose a role'),
  branchIds: branchIdsSchema,
});

/** The username is fixed after creation; passwords and PINs have their own endpoints. */
export const updateUserSchema = z.object({
  fullName: fullNameSchema,
  phone: phoneSchema,
  email: optionalEmailSchema,
  roleId: z.string().uuid('Choose a role'),
  branchIds: branchIdsSchema,
  active: z.boolean(),
});

/** The user's own password change (required after an administrator's reset). */
export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: passwordSchema })
  .refine((value) => value.currentPassword !== value.newPassword, { path: ['newPassword'], message: 'Choose a different password' });
/** null removes the PIN (the user can no longer unlock the POS with a PIN). */
export const setPinSchema = z.object({ pin: pinValueSchema.nullable() });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** Matches username, full name, phone or email. `search` is the older name of the same filter. */
  q: z.string().trim().max(50).optional(),
  search: z.string().trim().max(50).optional(),
  roleId: z.string().uuid().optional(),
  active: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  status: z.enum(['active', 'inactive', 'locked']).optional(),
});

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
export const USER_RRA_SYNC = ['SYNCED', 'PENDING', 'FAILED', 'NOT_SYNCED'] as const;
export type UserRraSync = (typeof USER_RRA_SYNC)[number];

/** Returned once by POST /users/:id/reset-password; the temporary password is never stored in clear. */
export type ResetPasswordResultDto = { user: UserDto; temporaryPassword: string };

export type UserListDto = { data: UserDto[]; page: number; pageSize: number; total: number };

/** Choices for the user form: every role and every active branch. */
export type UserOptionsDto = {
  roles: { id: string; name: string; isSystem: boolean }[];
  branches: { id: string; name: string; bhfId: string; companyName: string }[];
};
