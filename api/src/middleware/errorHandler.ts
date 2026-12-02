import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof AppError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
  }
  if (error instanceof ZodError) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error.flatten() } });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return res.status(409).json({ error: { code: 'CONFLICT', message: 'A record with these values already exists' } });
  }
  // Database protection of fiscal records (CMSR-56 / 60 / 81 triggers): never a 500.
  const text = error instanceof Error ? error.message : '';
  if (/Approved invoice .* cannot be modified|of approved invoice .* cannot be modified/.test(text)) {
    return res.status(409).json({ error: { code: 'INVOICE_LOCKED', message: 'A signed invoice cannot be changed or deleted. Use a refund or a copy.' } });
  }
  if (/cannot be modified/.test(text)) {
    return res.status(409).json({ error: { code: 'RECORD_LOCKED', message: 'This fiscal record cannot be changed or deleted.' } });
  }
  logger.error({ err: error }, 'Unhandled request error');
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
};
