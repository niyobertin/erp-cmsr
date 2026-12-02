import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

type ValidationSchemas = { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny };

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    if (schemas.body) req.body = schemas.body.parse(req.body);
    // Express 5 defines req.query as a getter, so the parsed value is set as an own property.
    if (schemas.query) Object.defineProperty(req, 'query', { value: schemas.query.parse(req.query), writable: true, configurable: true });
    if (schemas.params) req.params = schemas.params.parse(req.params);
    next();
  };
}
