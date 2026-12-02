import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { listRoutes } from './lib/listRoutes.js';
import { openApiDocument } from './lib/openapi/document.js';
import { documentedRoutes } from './lib/openapi/registry.js';

const app = createApp();
const apiRoutes = () => listRoutes(app).filter((route) => route.path.startsWith('/api/v1'));

describe('API documentation (OpenAPI)', () => {
  it('documents every /api/v1 route', () => {
    openApiDocument();
    const undocumented = apiRoutes()
      .map((route) => `${route.method} ${route.path}`)
      .filter((key) => !documentedRoutes.has(key));
    expect(undocumented).toEqual([]);
  });

  it('documents no route that does not exist', () => {
    const real = new Set(apiRoutes().map((route) => `${route.method} ${route.path}`));
    expect([...documentedRoutes.keys()].filter((key) => !real.has(key))).toEqual([]);
  });

  it('lists exactly the permissions each route enforces', () => {
    const mismatches = apiRoutes().flatMap((route) => {
      const doc = documentedRoutes.get(`${route.method} ${route.path}`);
      const documented = Array.isArray(doc?.access) ? [...doc.access].sort() : [];
      const enforced = [...route.permissions].sort();
      return JSON.stringify(documented) === JSON.stringify(enforced) ? [] : [`${route.method} ${route.path}: docs ${documented} vs route ${enforced}`];
    });
    expect(mismatches).toEqual([]);
  });

  it('serves the spec and the Swagger UI', async () => {
    const spec = await request(app).get('/api/docs/openapi.json').expect(200);
    expect(spec.body.openapi).toBe('3.0.3');
    expect(spec.body.paths['/api/v1/roles/{id}'].put['x-permissions']).toEqual(['settings.manage']);
    expect(spec.body.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer' });
    const ui = await request(app).get('/api/docs/').expect(200);
    expect(ui.text).toContain('swagger-ui');
  });
});
