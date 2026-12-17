import cors from 'cors';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { config } from './lib/config.js';
import { AppError } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { openApiDocument } from './lib/openapi/document.js';
import { requireAuth } from './middleware/auth.js';
import { readOnlyForAuditor } from './middleware/readOnlyForAuditor.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestId } from './middleware/requestId.js';
import { authRouter } from './modules/auth.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { purchasesRouter } from './modules/purchases/purchases.routes.js';
import { cashRouter } from './modules/cash/cash.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { branchDeviceRouter, deviceRouter } from './modules/device/device.routes.js';
import { vsdcRouter } from './modules/vsdc/vsdc.routes.js';
import { branchesRouter, companiesRouter } from './modules/organisation/organisation.routes.js';
import { permissionsRouter, rolesRouter } from './modules/roles/roles.routes.js';
import { settingsRouter, taxRatesRouter, versionRouter } from './modules/settings/settings.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { rraRouter } from './modules/rra/rra.routes.js';
import { rraDataRouter } from './modules/rra-data/rraData.routes.js';
import { outboxRouter } from './modules/outbox/outbox.routes.js';
import { categoriesRouter } from './modules/categories/categories.routes.js';
import { itemsRouter } from './modules/items/items.routes.js';
import { stockRouter } from './modules/stock/stock.routes.js';
import { customersRouter, taxpayersRouter } from './modules/customers/customers.routes.js';
import { suppliersRouter } from './modules/suppliers/suppliers.routes.js';
import { receiptsRouter } from './modules/receipts/receipts.routes.js';
import { journalRouter } from './modules/journal/journal.routes.js';
import { backupsRouter } from './modules/backups/backups.routes.js';
import { auditDataRouter } from './modules/audit-data/auditData.routes.js';
import { salesRouter } from './modules/sales/sales.routes.js';
import { trainingSalesRouter } from './modules/sales/training.routes.js';
import { proformaRouter } from './modules/sales/proforma.routes.js';
import { importsRouter, importsSyncRouter } from './modules/imports/imports.routes.js';
import { statementsRouter } from './modules/accounting/statements.routes.js';
import { payrollRouter } from './modules/payroll/payroll.routes.js';
import { attendanceRouter, departmentsRouter, employeesRouter, leaveEntitlementsRouter, leaveRouter } from './modules/hr/hr.routes.js';
import { apRouter, arRouter, bankRouter, expensesRouter } from './modules/finance/finance.routes.js';
import { accountsRouter, journalEntriesRouter, postingRulesRouter } from './modules/accounting/accounting.routes.js';
import { bankAccountsRouter, paymentsRouter } from './modules/payments/payments.routes.js';
import { salesOrdersRouter } from './modules/sales-orders/salesOrders.routes.js';
import { posRouter } from './modules/pos/pos.routes.js';
import { printersRouter } from './modules/printing/printers.routes.js';
import { serviceRouter } from './modules/service-mode/serviceMode.routes.js';
import './types/express.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers['x-request-id']?.toString() ?? 'unknown',
      // Never log tokens or cookies (AGENTS.md).
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  // API documentation (OpenAPI 3 generated from the route zod schemas).
  if (config.API_DOCS_ENABLED ?? config.NODE_ENV !== 'production') {
    app.get('/api/docs/openapi.json', (_req, res) => res.json(openApiDocument()));
    app.use(
      '/api/docs',
      swaggerUi.serve,
      swaggerUi.setup(openApiDocument(), {
        customSiteTitle: `${config.CIS_NAME} API`,
        swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, docExpansion: 'list', tagsSorter: 'alpha' },
      }),
    );
  }

  // Public routes.
  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);

  // Everything else under /api/v1 requires a valid access token, and every route declares
  // requirePermission(...) (enforced by the route-coverage test). Auditors can only read.
  app.use('/api/v1', requireAuth, readOnlyForAuditor);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/roles', rolesRouter);
  app.use('/api/v1/permissions', permissionsRouter);
  app.use('/api/v1/companies', companiesRouter);
  app.use('/api/v1/branches', branchesRouter);
  app.use('/api/v1/branches', branchDeviceRouter);
  app.use('/api/v1/devices', deviceRouter);
  app.use('/api/v1/vsdc', vsdcRouter);
  app.use('/api/v1/settings', settingsRouter);
  app.use('/api/v1/service', serviceRouter);
  app.use('/api/v1/tax-rates', taxRatesRouter);
  app.use('/api/v1/version', versionRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/purchases', purchasesRouter);
  app.use('/api/v1/cash', cashRouter);
  app.use('/api/v1/rra/taxpayers', taxpayersRouter);
  app.use('/api/v1/rra/sync/imports', importsSyncRouter);
  app.use('/api/v1/imports', importsRouter);
  app.use('/api/v1/rra', rraRouter);
  app.use('/api/v1/rra', rraDataRouter);
  app.use('/api/v1/vsdc/outbox', outboxRouter);
  app.use('/api/v1/items', itemsRouter);
  app.use('/api/v1/categories', categoriesRouter);
  app.use('/api/v1/stock', stockRouter);
  app.use('/api/v1/customers', customersRouter);
  app.use('/api/v1/suppliers', suppliersRouter);
  app.use('/api/v1/receipts', receiptsRouter);
  app.use('/api/v1/audit/journal', journalRouter);
  app.use('/api/v1/audit', auditDataRouter);
  app.use('/api/v1/backups', backupsRouter);
  app.use('/api/v1/sales', salesRouter);
  app.use('/api/v1/training/sales', trainingSalesRouter);
  app.use('/api/v1/proformas', proformaRouter);
  app.use('/api/v1/sales-orders', salesOrdersRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/accounts', accountsRouter);
  app.use('/api/v1/accounting', statementsRouter);
  app.use('/api/v1/ar', arRouter);
  app.use('/api/v1/ap', apRouter);
  app.use('/api/v1/expenses', expensesRouter);
  app.use('/api/v1/bank', bankRouter);
  app.use('/api/v1/payroll', payrollRouter);
  app.use('/api/v1/departments', departmentsRouter);
  app.use('/api/v1/employees', employeesRouter);
  app.use('/api/v1/attendance', attendanceRouter);
  app.use('/api/v1/leave-requests', leaveRouter);
  app.use('/api/v1/leave-entitlements', leaveEntitlementsRouter);
  app.use('/api/v1/journal-entries', journalEntriesRouter);
  app.use('/api/v1/posting-rules', postingRulesRouter);
  app.use('/api/v1/bank-accounts', bankAccountsRouter);
  app.use('/api/v1/printers', printersRouter);
  app.use('/api/v1/pos', posRouter);

  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')));
  app.use(errorHandler);
  return app;
}
