import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { prisma } from '../lib/prisma.js';
import { createTestCompany } from './helpers.js';

type Handler = (body: Record<string, unknown>) => unknown | Promise<unknown>;

/**
 * An in-process fake VSDC for e2e tests: records each request body per path and answers with the
 * handler the test sets (`fake.reply(path, handler)`). `fake.down(path)` destroys the socket.
 */
export async function startFakeVsdc() {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  const handlers = new Map<string, Handler | 'down'>();
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  app.post('/{*path}', async (req, res) => {
    requests.push({ path: req.path, body: req.body as Record<string, unknown> });
    const handler = handlers.get(req.path);
    if (handler === 'down') return req.socket.destroy();
    res.json(handler ? await handler(req.body as Record<string, unknown>) : { resultCd: '999', resultMsg: 'No handler', resultDt: '20261201000000', data: null });
  });
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    requests,
    reply(path: string, handler: Handler) {
      handlers.set(path, handler);
    },
    down(path: string) {
      handlers.set(path, 'down');
    },
    bodies: (path: string) => requests.filter((request) => request.path === path).map((request) => request.body),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export const vsdcOk = (data: unknown = null, resultCd = '000') => ({ resultCd, resultMsg: resultCd === '000' ? 'It is succeeded' : 'Result', resultDt: '20261201020000', data });

/** A company (HQ + Admin) with an initialized device pointing at the given VSDC URL. */
export async function createCompanyWithDevice(vsdcBaseUrl: string, name = 'VSDC TEST LTD') {
  const setup = await createTestCompany(name);
  const device = await prisma.device.create({
    data: { branchId: setup.hq.id, deviceSerial: `dvc-${Math.random().toString(36).slice(2, 10)}`, vsdcBaseUrl, initializedAt: new Date(), dvcId: 'DVC1' },
  });
  return { ...setup, device };
}
