import express from 'express';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { listRoutes } from './lib/listRoutes.js';
import { requirePermission } from './middleware/requirePermission.js';

const PUBLIC = [/^\/api\/v1\/auth(\/|$)/, /^\/api\/v1\/health(\/|$)/];

function unguarded(app: express.Express) {
  return listRoutes(app)
    .filter((route) => route.path.startsWith('/api/v1'))
    .filter((route) => !PUBLIC.some((pattern) => pattern.test(route.path)))
    .filter((route) => route.permissions.length === 0)
    .map((route) => `${route.method} ${route.path}`);
}

describe('route coverage (CMSR-23)', () => {
  it('every /api/v1 route except /auth/* and /health declares requirePermission', () => {
    const routes = listRoutes(createApp());
    expect(routes.length).toBeGreaterThan(0);
    expect(routes).toContainEqual({ method: 'PUT', path: '/api/v1/roles/:id', permissions: ['settings.manage'] });
    expect(unguarded(createApp())).toEqual([]);
  });

  it('detects an unguarded route, and accepts router-level guards', () => {
    const app = express();
    const open = express.Router();
    open.get('/', (_req, res) => res.end());
    const guarded = express.Router();
    guarded.use(requirePermission('items.manage'));
    guarded.post('/', (_req, res) => res.end());
    app.use('/api/v1/open', open);
    app.use('/api/v1/items', guarded);
    app.get('/api/v1/health', (_req, res) => res.end());
    expect(unguarded(app)).toEqual(['GET /api/v1/open']);
  });
});
