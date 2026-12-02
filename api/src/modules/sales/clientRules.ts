/**
 * Client identification for sales (CMSR-39, RRA #35, #37, Test T08). The rules themselves are the
 * shared validateSaleClient() (the POS pre-checks with the same function); this file loads the saved
 * customer and the company setting and turns a broken rule into AppError 400 on the right field.
 *
 * VSDC results at signing (step 33): 881 purchase code mandatory, 882 invalid, 883 already used, 884
 * invalid customer TIN come back from saveSales; the invoice becomes FAILED and nothing is printed.
 * vsdcResultError() maps them (field prcOrdCd / custTin); saleClientErrorField() puts them on the form.
 */
import type { Prisma } from '@prisma/client';
import { validateSaleClient, type NormalizedSaleClient, type SaleClient } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { getSettings } from '../settings/settings.service.js';

type Tx = Prisma.TransactionClient;

export async function resolveSaleClient(
  db: Pick<Tx, 'customer'>,
  input: SaleClient,
  ctx: { companyId: string },
): Promise<NormalizedSaleClient & { customerId: string | null }> {
  const customer = input.customerId
    ? await db.customer.findFirst({ where: { id: input.customerId, companyId: ctx.companyId }, select: { id: true, tin: true, name: true, mobile: true, active: true } })
    : null;
  if (input.customerId && !customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found', { field: 'customerId' });
  if (customer && !customer.active) throw new AppError(422, 'CUSTOMER_INACTIVE', 'This customer is deactivated', { field: 'customerId' });
  const { requireMobileWithoutTin } = await getSettings({ companyId: ctx.companyId });
  const result = validateSaleClient(input, customer, { requireMobileWithoutTin });
  if (!result.ok) {
    const first = result.issues[0]!;
    throw new AppError(400, first.code, first.message, { field: first.field, issues: result.issues });
  }
  return { ...result.client, customerId: customer?.id ?? null };
}
