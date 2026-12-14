import { Router } from 'express';
import type { Router as ExpressRouter } from 'express';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';

export const healthRouter: ExpressRouter = Router();

healthRouter.get('/', async (_req, res) => {
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    return res.json({ status: 'ok', name: config.CIS_NAME, version: config.CIS_VERSION, build: config.BUILD_HASH, support: config.SUPPORT_CONTACT, db: 'ok' });
  } catch {
    return res.json({ status: 'ok', name: config.CIS_NAME, version: config.CIS_VERSION, build: config.BUILD_HASH, support: config.SUPPORT_CONTACT, db: 'down' });
  }
});
