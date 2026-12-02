import { PERMISSIONS, PERMISSION_CODES, createRoleSchema, updateRoleSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const roleSchema = registry.register(
  'Role',
  z.object({
    id: z.string().uuid(),
    name: z.string().openapi({ example: 'Supervisor' }),
    description: z.string().nullable(),
    isSystem: z.boolean().openapi({ description: 'One of the six default roles (name cannot change)' }),
    permissions: z.array(z.enum(PERMISSION_CODES)),
    userCount: z.number().int(),
  }),
);

const permissionSchema = registry.register(
  'Permission',
  z.object({
    code: z.enum(PERMISSION_CODES),
    description: z.string(),
    area: z.string().openapi({ example: 'sales', description: 'Grouping for the permission matrix' }),
  }),
);

const idParams = z.object({ id: z.string().uuid().openapi({ description: 'Role id' }) });
const tag = 'Roles & permissions';
const settings = [PERMISSIONS.SETTINGS_MANAGE] as const;

documentRoute({
  method: 'get',
  path: '/api/v1/roles',
  tag,
  summary: 'List roles with their permissions',
  access: settings,
  responses: { 200: { description: 'All roles, default roles first', schema: z.object({ data: z.array(roleSchema) }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/roles',
  tag,
  summary: 'Create a custom role',
  description: 'Permission codes are de-duplicated and sorted. Recorded in the audit log (CREATE Role).',
  access: settings,
  body: registry.register('CreateRoleRequest', createRoleSchema),
  responses: {
    201: { description: 'Role created', schema: roleSchema },
    409: { description: 'Name already used (ROLE_NAME_TAKEN)' },
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/roles/:id',
  tag,
  summary: "Replace a role's permissions (and name/description)",
  description:
    '`permissions` replaces the full set. Takes effect immediately on this API instance and within 60 s elsewhere. Recorded in the audit log with before/after (UPDATE Role).',
  access: settings,
  params: idParams,
  body: registry.register('UpdateRoleRequest', updateRoleSchema),
  responses: {
    200: { description: 'Role updated', schema: roleSchema },
    404: { description: 'Role not found (ROLE_NOT_FOUND)' },
    409: { description: 'Admin role is locked (ROLE_LOCKED), default roles cannot be renamed (SYSTEM_ROLE_RENAME), or name taken (ROLE_NAME_TAKEN)' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/permissions',
  tag,
  summary: 'List all permission codes',
  access: settings,
  responses: { 200: { description: 'The 18 permission codes', schema: z.object({ data: z.array(permissionSchema) }) } },
});
