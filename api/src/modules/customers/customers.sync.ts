/**
 * Customer backup to RRA (CMSR-38, RRA #62): POST /branches/saveBrancheCustomers through the outbox.
 *
 * Every create, update and (de)activation of a customer with a TIN queues the full customer, in the
 * same transaction as the change, to the company's sync device (head office first). Customers are
 * company data, so one device is enough (the same choice as items, CMSR-35). The worker adds
 * tin / bhfId. The spec makes custTin mandatory, so a customer without a TIN is not sent; when a TIN
 * is removed, the old record is sent once more with useYn "N" so RRA does not keep it active.
 */
import type { Prisma } from '@prisma/client';
import type { CustomerSave } from '@cmsr/vsdc-types';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { actorOf, itemSyncDeviceId as companySyncDeviceId } from '../items/items.sync.js';
import { CUSTOMER_SOURCE_TYPE, SAVE_BRANCH_CUSTOMERS_PATH } from './customers.onSent.js';

export { CUSTOMER_SOURCE_TYPE, SAVE_BRANCH_CUSTOMERS_PATH, markCustomerFailed, markCustomerSent } from './customers.onSent.js';

type Tx = Prisma.TransactionClient;

export type SyncCustomer = {
  custNo: string;
  tin: string;
  name: string;
  mobile: string | null;
  email: string | null;
  address: string | null;
  active: boolean;
};
export type CustomerActor = { username: string; fullName: string | null };

/** saveBrancheCustomers body (without tin / bhfId) in the spec's field order. */
export function toSaveBranchCustomerPayload(
  customer: SyncCustomer,
  actor: CustomerActor,
  useYn: 'Y' | 'N' = customer.active ? 'Y' : 'N',
): CustomerSave {
  const actorName = actor.fullName || actor.username;
  return {
    custNo: customer.custNo,
    custTin: customer.tin,
    custNm: customer.name,
    adrs: customer.address,
    telNo: customer.mobile,
    email: customer.email,
    faxNo: null,
    useYn,
    remark: null,
    // Who first registered the customer is not kept separately: regr* and modr* are the user making
    // this change (the spec sample does the same).
    regrNm: actorName,
    regrId: actor.username,
    modrNm: actorName,
    modrId: actor.username,
  };
}

/**
 * Queues the customer's current state (and, when `removedTin` is given, a last useYn "N" message for
 * the TIN that was removed). Returns the number of queued messages: 0 when the company has no
 * initialized device yet or there is nothing to send. The caller sets syncStatus in the same transaction.
 */
export async function enqueueCustomerBackup(
  tx: Tx,
  customer: Omit<SyncCustomer, 'tin'> & { id: string; companyId: string; tin: string | null },
  actorId: string,
  removedTin?: string | null,
): Promise<number> {
  const messages: CustomerSave[] = [];
  const actor = await actorOf(tx, actorId);
  if (customer.tin) messages.push(toSaveBranchCustomerPayload({ ...customer, tin: customer.tin }, actor));
  else if (removedTin) messages.push(toSaveBranchCustomerPayload({ ...customer, tin: removedTin }, actor, 'N'));
  if (messages.length === 0) return 0;
  const deviceId = await companySyncDeviceId(tx, customer.companyId);
  if (!deviceId) return 0;
  for (const payload of messages) {
    await enqueue(tx, { deviceId, endpoint: SAVE_BRANCH_CUSTOMERS_PATH, sourceType: CUSTOMER_SOURCE_TYPE, sourceId: customer.id, payload });
  }
  return messages.length;
}
