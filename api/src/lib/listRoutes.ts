import type { Express } from 'express';
import { isPermissionGuard, PERMISSION_GUARD } from '../middleware/requirePermission.js';

type Layer = {
  rawPath?: unknown;
  handle: unknown;
  route?: { path: unknown; methods: Record<string, boolean>; stack: Layer[] };
};

export type RouteInfo = { method: string; path: string; permissions: string[] };

function joinPath(prefix: string, path: unknown): string {
  const part = typeof path === 'string' ? path : '';
  const joined = `${prefix}/${part}`.replace(/\/+/g, '/');
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
}

function stackOf(handle: unknown): Layer[] | undefined {
  if (typeof handle !== 'function') return undefined;
  const stack = (handle as { stack?: unknown }).stack;
  return Array.isArray(stack) ? (stack as Layer[]) : undefined;
}

function guardCodes(handle: unknown): string[] {
  return isPermissionGuard(handle) ? [...handle[PERMISSION_GUARD]] : [];
}

/**
 * Walks the Express 5 router stack and lists every route with the permission codes guarding it,
 * including guards added with router.use(requirePermission(...)) before the route.
 */
export function listRoutes(app: Express): RouteInfo[] {
  const routes: RouteInfo[] = [];

  function walk(stack: Layer[], prefix: string, inherited: string[]) {
    let levelGuards = [...inherited];
    for (const layer of stack) {
      if (layer.route) {
        const codes = [...levelGuards, ...layer.route.stack.flatMap((child) => guardCodes(child.handle))];
        const path = joinPath(prefix, layer.route.path);
        for (const [method, enabled] of Object.entries(layer.route.methods)) {
          if (enabled && method !== '_all') routes.push({ method: method.toUpperCase(), path, permissions: codes });
        }
        continue;
      }
      const child = stackOf(layer.handle);
      if (child) {
        walk(child, joinPath(prefix, layer.rawPath), levelGuards);
      } else if (isPermissionGuard(layer.handle)) {
        levelGuards = [...levelGuards, ...guardCodes(layer.handle)];
      }
    }
  }

  const router = (app as unknown as { router?: { stack: Layer[] } }).router;
  walk(router?.stack ?? [], '', []);
  return routes;
}
