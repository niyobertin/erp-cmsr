import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { VSDC_HEALTH, type VsdcHealthDto } from '@cmsr/shared';
import { io as connect } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { attachRealtime } from '../../lib/realtime.js';
import { getRedis } from '../../lib/redis.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { requireVsdcAvailable } from '../../middleware/requireVsdcAvailable.js';
import { createTestUser } from '../../test/helpers.js';

const app = createApp();
let deviceId = '';
let branchId = '';
let cashier: Awaited<ReturnType<typeof createTestUser>>;

const uniqueTin = () => String(Math.floor(100_000_000 + Math.random() * 899_999_999));
const setFailures = (failures: number) => getRedis().hset(VSDC_HEALTH.redisKey(deviceId), { failures: String(failures) });

beforeAll(async () => {
  const company = await prisma.company.create({
    data: { tin: uniqueTin(), legalName: 'HEALTH TEST LTD', tradeName: 'Health Test', addressLine1: 'KN 1 St' },
  });
  const branch = await prisma.branch.create({ data: { companyId: company.id, bhfId: '00', name: 'HQ', isHq: true } });
  branchId = branch.id;
  const device = await prisma.device.create({
    data: {
      branchId,
      deviceSerial: `dvc-${Date.now()}`,
      vsdcBaseUrl: 'http://localhost:8089',
      initializedAt: new Date(),
      lastHealthOkAt: new Date(),
    },
  });
  deviceId = device.id;
  cashier = await createTestUser({ role: 'Cashier', branchIds: [branchId] });
});
beforeEach(async () => {
  await getRedis().del(VSDC_HEALTH.redisKey(deviceId));
  await prisma.device.update({ where: { id: deviceId }, data: { lastHealthOkAt: new Date() } });
});
afterAll(async () => {
  await getRedis().del(VSDC_HEALTH.redisKey(deviceId));
  getRedis().disconnect();
  await prisma.$disconnect();
});

describe('GET /api/v1/vsdc/health', () => {
  it('reports OK, DEGRADED after 1–2 failures and BLOCKED after 3', async () => {
    const ok = await request(app).get('/api/v1/vsdc/health').set(cashier.auth).expect(200);
    expect(ok.body).toMatchObject({ deviceId, branchId, status: 'OK', failures: 0 });

    await setFailures(2);
    const degraded = await request(app).get(`/api/v1/vsdc/health?deviceId=${deviceId}`).set(cashier.auth).expect(200);
    expect(degraded.body).toMatchObject({ status: 'DEGRADED', failures: 2 });

    await setFailures(3);
    const blocked = await request(app).get('/api/v1/vsdc/health').set(cashier.auth).expect(200);
    expect(blocked.body.status).toBe('BLOCKED');
  });

  it('is BLOCKED when the last successful check is older than 3 minutes (worker silent)', async () => {
    await prisma.device.update({ where: { id: deviceId }, data: { lastHealthOkAt: new Date(Date.now() - 4 * 60_000) } });
    const res = await request(app).get('/api/v1/vsdc/health').set(cashier.auth).expect(200);
    expect(res.body).toMatchObject({ status: 'BLOCKED', failures: 0 });
  });

  it('hides devices of branches the user is not assigned to', async () => {
    const outsider = await createTestUser({ role: 'Cashier' });
    await request(app).get(`/api/v1/vsdc/health?deviceId=${deviceId}`).set(outsider.auth).expect(404);
  });
});

describe('requireVsdcAvailable', () => {
  const salesApp = express()
    .post('/receipt', (req, _res, next) => {
      req.deviceId = deviceId;
      next();
    }, requireVsdcAvailable, (_req, res) => {
      res.status(201).json({ issued: true });
    })
    .use(errorHandler);

  it('answers 423 VSDC_BLOCKED while BLOCKED and lets receipts through once the VSDC recovers', async () => {
    await setFailures(3);
    const blocked = await request(salesApp).post('/receipt').expect(423);
    expect(blocked.body.error.code).toBe('VSDC_BLOCKED');

    await setFailures(1); // DEGRADED still sells
    await request(salesApp).post('/receipt').expect(201);
    await setFailures(0);
    await request(salesApp).post('/receipt').expect(201);
  });
});

describe('socket.io /events', () => {
  let server: Server;
  let realtime: ReturnType<typeof attachRealtime>;
  let url = '';

  beforeAll(async () => {
    server = createServer(app);
    realtime = attachRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${VSDC_HEALTH.namespace}`;
  });
  afterAll(async () => {
    await realtime.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('relays vsdc.status from the worker channel to the branch room', async () => {
    const socket = connect(url, { auth: { token: cashier.token }, transports: ['websocket'] });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const received = new Promise<VsdcHealthDto>((resolve) => socket.on(VSDC_HEALTH.event, resolve));
    const dto: VsdcHealthDto = { deviceId, branchId, status: 'BLOCKED', lastOkAt: null, failures: 3, since: new Date().toISOString(), checkedAt: null };
    // Give the subscriber a moment to finish SUBSCRIBE before publishing.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await getRedis().publish(VSDC_HEALTH.channel, JSON.stringify(dto));
    expect(await received).toMatchObject({ deviceId, status: 'BLOCKED' });
    socket.close();
  });

  it('refuses a connection without a valid token', async () => {
    const socket = connect(url, { auth: { token: 'nope' }, transports: ['websocket'] });
    const error = await new Promise<Error>((resolve) => socket.on('connect_error', resolve));
    expect(error.message).toBe('UNAUTHORIZED');
    socket.close();
  });
});
