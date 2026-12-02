import { prisma } from './prisma.js';

/** Role permissions are cached in memory for 60 s; role changes invalidate immediately on this instance. */
export const PERMISSION_CACHE_TTL_MS = 60_000;

type Entry = { codes: ReadonlySet<string>; expiresAt: number };
const cache = new Map<string, Entry>();

export async function getRolePermissions(roleId: string | null): Promise<ReadonlySet<string>> {
  if (!roleId) return new Set();
  const hit = cache.get(roleId);
  if (hit && hit.expiresAt > Date.now()) return hit.codes;

  const rows = await prisma.rolePermission.findMany({ where: { roleId }, select: { permissionCode: true } });
  const codes = new Set(rows.map((row) => row.permissionCode));
  cache.set(roleId, { codes, expiresAt: Date.now() + PERMISSION_CACHE_TTL_MS });
  return codes;
}

/** Drop one role (or every role) from the cache. Call after a role's permissions change. */
export function invalidateRolePermissions(roleId?: string): void {
  if (roleId) cache.delete(roleId);
  else cache.clear();
}
