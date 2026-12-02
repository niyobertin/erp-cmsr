import { PERMISSIONS, USER_RRA_SYNC, createUserSchema, listUsersQuerySchema, setPinSchema, updateUserSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Users';
const manage = [PERMISSIONS.USERS_MANAGE] as const;
const read = [PERMISSIONS.USERS_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

const userSchema = registry.register(
  'User',
  z.object({
    id: z.string().uuid(),
    username: z.string().openapi({ example: 'cashier' }),
    fullName: z.string().nullable(),
    phone: z.string().nullable().openapi({ example: '0788000000' }),
    email: z.string().nullable(),
    roleId: z.string().uuid().nullable(),
    roleName: z.string().nullable().openapi({ example: 'Cashier' }),
    active: z.boolean(),
    mustChangePassword: z.boolean().openapi({ description: 'Must choose a new password (after an administrator reset)' }),
    rraSync: z.enum(USER_RRA_SYNC).openapi({ description: 'Backup to RRA (/branches/saveBrancheUsers): SYNCED, PENDING (in the outbox), FAILED (DEAD row) or NOT_SYNCED' }),
    syncedToRraAt: z.string().datetime().nullable().openapi({ description: 'When RRA last accepted every queued message of this user' }),
    lockedUntil: z.string().datetime().nullable().openapi({ description: 'Set while locked after too many failed sign-ins' }),
    hasPin: z.boolean().openapi({ description: 'A POS PIN is set (the PIN itself is never returned)' }),
    branches: z.array(z.object({ id: z.string().uuid(), name: z.string().nullable(), bhfId: z.string().nullable() })),
    lastLoginAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  }),
);

const params = z.object({ id: z.string().uuid().openapi({ description: 'User id' }) });
const notFound = { description: 'USER_NOT_FOUND' };

documentRoute({
  method: 'get',
  path: '/api/v1/users',
  tag,
  summary: 'List users',
  description: 'Paginated. `q` (or the older `search`) matches username, full name, phone or email; `active` is true or false; `status` is active, inactive or locked.',
  access: read,
  query: listUsersQuerySchema,
  responses: {
    200: {
      description: 'One page of users',
      schema: z.object({ data: z.array(userSchema), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/users/options',
  tag,
  summary: 'Roles and branches for the user form',
  access: read,
  responses: {
    200: {
      description: 'Every role and every active branch',
      schema: registry.register(
        'UserOptions',
        z.object({
          roles: z.array(z.object({ id: z.string().uuid(), name: z.string(), isSystem: z.boolean() })),
          branches: z.array(z.object({ id: z.string().uuid(), name: z.string(), bhfId: z.string(), companyName: z.string() })),
        }),
      ),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/users/:id',
  tag,
  summary: 'Get a user',
  access: read,
  params,
  responses: { 200: { description: 'The user', schema: userSchema }, 404: notFound },
});

documentRoute({
  method: 'post',
  path: '/api/v1/users',
  tag,
  summary: 'Create a user',
  description:
    'Passwords and PINs are stored as argon2id hashes. Audited as CREATE User (hashes are never logged). In the same transaction the account is queued for RRA (/branches/saveBrancheUsers, one outbox row per branch with an initialized device; `pwd` is the argon2id hash, never the plain password).',
  access: manage,
  body: registry.register('CreateUserRequest', createUserSchema),
  responses: {
    201: { description: 'User created', schema: userSchema },
    409: { description: 'Username or email already used (USERNAME_TAKEN, EMAIL_TAKEN)' },
    422: { description: 'Unknown role (ROLE_NOT_FOUND) or unknown/inactive branch (BRANCH_NOT_FOUND)' },
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/users/:id',
  tag,
  summary: "Update a user's name, role, branches and status",
  description:
    '`branchIds` replaces the full set. Changes apply on the next request. Deactivating signs the user out everywhere. Users are never deleted. Audited with before/after. Queues /branches/saveBrancheUsers for every branch (useYn N when inactive, and for branches the user was removed from).',
  access: manage,
  params,
  body: registry.register('UpdateUserRequest', updateUserSchema),
  responses: {
    200: { description: 'User updated', schema: userSchema },
    404: notFound,
    409: { description: 'Deactivating yourself (CANNOT_DEACTIVATE_SELF), removing the last active Admin (LAST_ADMIN) or email already used (EMAIL_TAKEN)' },
    422: { description: 'Unknown role or branch' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/users/:id/reset-password',
  tag,
  summary: 'Reset a password to a one-time temporary password',
  description:
    'Generates a temporary password, returned only in this response (Cache-Control: no-store). Unlocks the account, sets mustChangePassword, signs the user out of every device and queues the new hash for RRA.',
  access: manage,
  params,
  responses: {
    200: {
      description: 'Password reset',
      schema: registry.register('ResetPasswordResult', z.object({ user: userSchema, temporaryPassword: z.string().openapi({ example: 'k7Rm2xQp9a' }) })),
    },
    404: notFound,
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/users/:id/pin',
  tag,
  summary: 'Set or remove the POS PIN',
  description: '`pin: null` removes the PIN.',
  access: manage,
  params,
  body: registry.register('SetPinRequest', setPinSchema),
  responses: { 200: { description: 'PIN updated', schema: userSchema }, 404: notFound },
});
