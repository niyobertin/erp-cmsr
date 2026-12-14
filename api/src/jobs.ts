/**
 * Entry point for the worker (`@cmsr/api/jobs`): job logic that needs the API's Prisma models but none
 * of its config or HTTP code. Every function takes its PrismaClient (and VSDC caller) as arguments.
 */
export { VsdcClient, VsdcUnavailableError } from './lib/vsdc/client.js';
export { findSyncDevice, syncCodes, syncItemClasses, type SyncDevice, type VsdcCaller } from './modules/rra/rra.sync.js';
export {
  createPrismaOutboxDeps,
  devicesWithDueRows,
  processDeviceOutbox,
  registerOnDead,
  registerOnSent,
  type OutboxDeps,
  type OutboxRunResult,
} from './lib/outbox/outbox.processor.js';
export { syncBranchesFromRra, syncNotices } from './modules/rra-data/rraData.sync.js';
export { expireOpenProformas } from './modules/sales/proforma.service.js';
export { reconcileUnansweredReceipts } from './modules/sales/sales.service.js';
export { listCompanySyncDevices } from './modules/rra-data/companyDevices.js';
export { USER_SOURCE_TYPE, markUserSyncedToRra } from './modules/users/users.onSent.js';
export { ITEM_SOURCE_TYPE, markItemFailed, markItemSent } from './modules/items/items.onSent.js';
export { STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementFailed, markStockMovementSent } from './modules/stock/stock.onSent.js';
export { CUSTOMER_SOURCE_TYPE, markCustomerFailed, markCustomerSent } from './modules/customers/customers.onSent.js';
export { PURCHASE_SOURCE_TYPE, markPurchaseFailed, markPurchaseSent } from './modules/purchases/purchases.onSent.js';
export { syncIncomingPurchases } from './modules/purchases/incoming.service.js';
export { syncImports } from './modules/imports/imports.service.js';
export { IMPORT_SOURCE_TYPE, markImportFailed, markImportSent } from './modules/imports/imports.onSent.js';
export { syncTransfersSeen } from './modules/stock/transfers.service.js';
