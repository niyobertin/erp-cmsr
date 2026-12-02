/**
 * RRA taxpayer lookup (CMSR-38): POST /customers/selectCustomer { custmTin } through the company's
 * initialized device (the caller's active branch first). Read-only, no DB transaction is open.
 *
 *  000 with the taxpayer, status A → the taxpayer
 *  status D (discarded)             → 422 TAXPAYER_DISCARDED (details carry the taxpayer)
 *  001 / no matching row            → 404 TAXPAYER_NOT_FOUND
 *  another resultCd                 → its mapped error (vsdcResultError)
 *  no answer                        → 503 VSDC_UNAVAILABLE; no initialized device → 423
 */
import { isVsdcSuccess, type TaxpayerDto } from '@cmsr/shared';
import type { SelectCustomerResponse } from '@cmsr/vsdc-types';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, type TenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice } from '../rra/rra.sync.js';

export const SELECT_CUSTOMER_PATH = '/customers/selectCustomer';

export type TaxpayerContext = TenantContext & { branchId?: string };

const text = (value: string | null | undefined): string | null => (value?.trim() ? value.trim() : null);

export async function lookupTaxpayer(tin: string, ctx: TaxpayerContext): Promise<TaxpayerDto> {
  const companyId = requireCompany(ctx);
  const device = await findSyncDevice(prisma, { companyId, branchId: ctx.branchId });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Initialize a VSDC device first: TINs are checked with RRA through it');
  let response;
  try {
    response = await clientFor(device).call<SelectCustomerResponse>(SELECT_CUSTOMER_PATH, { custmTin: tin });
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
  const notFound = () => new AppError(404, 'TAXPAYER_NOT_FOUND', `RRA has no taxpayer with the TIN ${tin}`, { field: 'tin' });
  if (response.resultCd === '001') throw notFound();
  if (!isVsdcSuccess(response.resultCd)) throw vsdcResultError(response.resultCd, response.resultMsg);
  const row = response.data?.custList?.find((candidate) => candidate.tin === tin);
  if (!row) throw notFound();
  const taxpayer: TaxpayerDto = {
    tin: row.tin,
    name: row.taxprNm.trim(),
    status: row.taxprSttsCd,
    province: text(row.prvncNm),
    district: text(row.dstrtNm),
    sector: text(row.sctrNm),
    location: text(row.locDesc),
  };
  if (taxpayer.status !== 'A') {
    throw new AppError(422, 'TAXPAYER_DISCARDED', `${taxpayer.name} (TIN ${tin}) is not an active taxpayer at RRA`, { field: 'tin', taxpayer });
  }
  return taxpayer;
}
