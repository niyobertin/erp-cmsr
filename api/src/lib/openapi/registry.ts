import { OpenAPIRegistry, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import type { PermissionCode } from '@cmsr/shared';
import { z, type ZodTypeAny } from 'zod';

extendZodWithOpenApi(z);

/**
 * Single OpenAPI registry for the API. Each module documents its routes in `<module>.openapi.ts`
 * with `documentRoute(...)`; `docsCoverage.test.ts` fails if any /api/v1 route is undocumented or if
 * its documented permissions differ from the route's requirePermission(...).
 */
export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: '15-minute access token from POST /api/v1/auth/login or /auth/refresh.',
});

export const refreshCookie = registry.registerComponent('securitySchemes', 'refreshCookie', {
  type: 'apiKey',
  in: 'cookie',
  name: 'refreshToken',
  description: 'httpOnly refresh token cookie set by /auth/login (path /api/v1/auth).',
});

export const errorSchema = registry.register(
  'Error',
  z
    .object({
      error: z.object({
        code: z.string().openapi({ example: 'FORBIDDEN' }),
        message: z.string().openapi({ example: 'You do not have permission to do this' }),
        details: z.unknown().optional(),
      }),
    })
    .openapi({ description: 'Every error uses this shape; `code` is SCREAMING_SNAKE.' }),
);

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type ResponseSpec = { description: string; schema?: ZodTypeAny };

export type RouteDoc = {
  method: Method;
  /** Express-style path, e.g. /api/v1/roles/:id */
  path: string;
  tag: string;
  summary: string;
  description?: string;
  /** Codes passed to requirePermission(...), 'public' (no token) or 'authenticated' (token, no permission). */
  access: readonly PermissionCode[] | 'public' | 'authenticated' | 'refresh-cookie';
  /** Route also uses branchScope (x-branch-id). */
  branchScoped?: boolean;
  params?: z.AnyZodObject;
  query?: z.AnyZodObject;
  body?: ZodTypeAny;
  responses: Record<number, ResponseSpec>;
};

/** Documented routes, keyed "METHOD /express/path", for the docs-coverage test. */
export const documentedRoutes = new Map<string, RouteDoc>();

const toOpenApiPath = (path: string) => path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');

const jsonError = (description: string) => ({ description, content: { 'application/json': { schema: errorSchema } } });

export function documentRoute(doc: RouteDoc): void {
  const key = `${doc.method.toUpperCase()} ${doc.path}`;
  if (documentedRoutes.has(key)) throw new Error(`Route documented twice: ${key}`);
  documentedRoutes.set(key, doc);

  const permissionCodes = Array.isArray(doc.access) ? (doc.access as readonly PermissionCode[]) : [];
  const accessText =
    doc.access === 'public'
      ? 'Public: no token needed.'
      : doc.access === 'authenticated'
        ? 'Requires a valid access token. No permission code.'
        : doc.access === 'refresh-cookie'
          ? 'Uses the refresh token cookie instead of an access token.'
          : `Requires a token whose role holds **any** of: ${permissionCodes.map((code) => `\`${code}\``).join(', ')}.`;

  const responses: Record<string, unknown> = {};
  for (const [status, spec] of Object.entries(doc.responses)) {
    responses[status] = spec.schema
      ? { description: spec.description, content: { 'application/json': { schema: spec.schema } } }
      : Number(status) >= 400
        ? jsonError(spec.description)
        : { description: spec.description };
  }
  if ((doc.body || doc.params || doc.query) && !responses[400]) responses[400] = jsonError('Validation failed (VALIDATION_ERROR).');
  if (doc.access !== 'public' && !responses[401]) responses[401] = jsonError('Missing, invalid or expired credentials.');
  if (permissionCodes.length > 0 && !responses[403]) {
    responses[403] = jsonError(
      doc.branchScoped
        ? 'Missing permission (FORBIDDEN), read-only Auditor role (READ_ONLY_ROLE), or branch not assigned (BRANCH_FORBIDDEN).'
        : 'Missing permission (FORBIDDEN) or read-only Auditor role (READ_ONLY_ROLE).',
    );
  }
  responses[500] ??= jsonError('Unexpected server error (INTERNAL).');

  const security =
    doc.access === 'public' ? [] : doc.access === 'refresh-cookie' ? [{ [refreshCookie.name]: [] }] : [{ [bearerAuth.name]: [] }];

  registry.registerPath({
    method: doc.method,
    path: toOpenApiPath(doc.path),
    tags: [doc.tag],
    summary: doc.summary,
    description: [doc.description, accessText].filter(Boolean).join('\n\n'),
    security,
    request: {
      params: doc.params,
      query: doc.query,
      headers: doc.branchScoped
        ? z.object({ 'x-branch-id': z.string().uuid().optional().openapi({ description: 'Active branch; defaults to the token branch.' }) })
        : undefined,
      body: doc.body ? { required: true, content: { 'application/json': { schema: doc.body } } } : undefined,
    },
    responses: responses as never,
    ...(permissionCodes.length > 0 ? { 'x-permissions': permissionCodes } : {}),
  });
}
