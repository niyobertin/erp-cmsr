import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';

/** A PENDING key older than this belongs to a request that died (process crash): it may be retried. */
const STALE_MS = 2 * 60 * 1000;
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Idempotency-Key (AGENTS §4) for sales, refunds and payments. Attach after validate().
 *
 *  - The header is required (400 IDEMPOTENCY_KEY_REQUIRED); keys are scoped to the caller's company.
 *  - Same key + same body (method, path and body hash) after a success → the stored response again,
 *    with header Idempotent-Replayed: true. Nothing runs twice, so a double click or a retried request
 *    never creates two signed receipts.
 *  - Same key + other body → 409 IDEMPOTENCY_KEY_REUSED.
 *  - Same key while the first request still runs → 409 IDEMPOTENCY_IN_PROGRESS.
 *  - Only successes (2xx) are stored. After an error the key is released so the same cart can be
 *    sent again once the problem is fixed (the failed invoice stays FAILED, unsigned).
 */
export function idempotency() {
  return async function idempotencyMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const key = req.header('idempotency-key')?.trim();
    if (!key) return next(new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header (a new UUID per cart)'));
    if (!KEY_PATTERN.test(key)) return next(new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'Idempotency-Key must be 8–100 letters, digits, "-" or "_"'));
    const companyId = req.user?.companyId;
    if (!companyId) return next(new AppError(403, 'COMPANY_REQUIRED', 'Create or join an organisation first'));

    const requestHash = createHash('sha256')
      .update(`${req.method} ${req.baseUrl}${req.path}\n${JSON.stringify(req.body ?? null)}`)
      .digest('hex');
    const where = { companyId_key: { companyId, key } };

    const claim = async (): Promise<boolean> => {
      try {
        await prisma.idempotencyKey.create({ data: { companyId, key, userId: req.user!.id, requestHash, status: 'PENDING' } });
        return true;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
        throw error;
      }
    };

    if (!(await claim())) {
      const existing = await prisma.idempotencyKey.findUnique({ where });
      if (!existing) return next(new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'This request is already being processed. Wait a moment.'));
      if (existing.requestHash !== requestHash) {
        return next(new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request'));
      }
      if (existing.status === 'DONE') {
        res.setHeader('Idempotent-Replayed', 'true');
        res.status(existing.responseStatus ?? 200).json(existing.responseBody);
        return;
      }
      const stale = Date.now() - existing.updatedAt.getTime() > STALE_MS;
      if (!stale) return next(new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'This request is already being processed. Wait a moment.'));
      await prisma.idempotencyKey.deleteMany({ where: { companyId, key, status: 'PENDING', updatedAt: existing.updatedAt } });
      if (!(await claim())) return next(new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'This request is already being processed. Wait a moment.'));
    }

    // Store a success (or release the key after an error) BEFORE the answer leaves, so a retry that
    // arrives right after the response already finds the stored result.
    const json = res.json.bind(res);
    res.json = ((payload: unknown) => {
      const success = res.statusCode >= 200 && res.statusCode < 300;
      const record = success
        ? prisma.idempotencyKey.update({ where, data: { status: 'DONE', responseStatus: res.statusCode, responseBody: (payload ?? null) as Prisma.InputJsonValue } })
        : prisma.idempotencyKey.deleteMany({ where: { companyId, key, status: 'PENDING' } });
      record
        .catch((error: unknown) => logger.error({ err: error, key }, 'Could not record the idempotency result'))
        .finally(() => json(payload));
      return res;
    }) as typeof res.json;
    next();
  };
}
