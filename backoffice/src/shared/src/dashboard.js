import { z } from 'zod';
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-01');
/** GET /api/v1/dashboard/summary query. Dates are Kigali calendar days, both inclusive; default is this month. */
export const dashboardQuerySchema = z
    .object({ from: isoDate.optional(), to: isoDate.optional() })
    .refine((q) => (q.from === undefined) === (q.to === undefined), { message: 'Give both from and to, or neither', path: ['to'] })
    .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be on or before to', path: ['from'] });
//# sourceMappingURL=dashboard.js.map