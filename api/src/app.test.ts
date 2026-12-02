import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { AppError } from './lib/errors.js';
import { errorHandler } from './middleware/errorHandler.js';
import express from 'express';
import { z } from 'zod';
import { validate } from './middleware/validate.js';

describe('API shell', () => {
  it('returns health status', async () => {
    vi.spyOn(prisma, '$queryRawUnsafe').mockResolvedValue([]);
    const response = await request(createApp()).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('formats unknown routes as JSON', async () => {
    const response = await request(createApp()).get('/missing');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('formats AppError and ZodError responses', async () => {
    const app = express();
    app.use(express.json());
    app.post('/app-error', () => { throw new AppError(422, 'RULE', 'Rule failed'); });
    app.post('/zod-error', validate({ body: z.object({ name: z.string() }) }), (_req, res) => res.sendStatus(204));
    app.use(errorHandler);
    await request(app).post('/app-error').expect(422, { error: { code: 'RULE', message: 'Rule failed' } });
    const response = await request(app).post('/zod-error').send({});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
