import type { Request } from 'express';
import { AppError } from './errors.js';

/**
 * Company (tenant) isolation. Every service receives the caller's companyId (User.companyId, loaded
 * fresh by requireAuth on every request) and filters every query by it. Records of another company
 * answer 404, exactly like records that do not exist, so ids of other tenants are never confirmed.
 * companyId is null only for a user who has not created or joined an organisation yet.
 */
export type TenantContext = { userId: string; companyId: string | null; ip?: string };

export function tenantContext(req: Request): TenantContext {
  return { userId: req.user!.id, companyId: req.user!.companyId, ip: req.ip };
}

/** The caller's company, or 403 COMPANY_REQUIRED for a user with no organisation yet (writes only). */
export function requireCompany(ctx: { companyId: string | null }): string {
  if (!ctx.companyId) throw new AppError(403, 'COMPANY_REQUIRED', 'Create or join an organisation first');
  return ctx.companyId;
}

/**
 * A Prisma filter that matches nothing when the caller has no company. Use it in reads so a user with
 * no organisation sees empty lists and 404s rather than rows with a null companyId.
 */
export const NO_COMPANY = '00000000-0000-0000-0000-000000000000';
export const companyFilter = (ctx: { companyId: string | null }): string => ctx.companyId ?? NO_COMPANY;
