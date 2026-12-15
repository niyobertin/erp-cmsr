import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi';
import { config } from '../config.js';
import { registry } from './registry.js';
// Each module's documentation registers itself on import.
import '../../modules/health/health.openapi.js';
import '../../modules/auth.openapi.js';
import '../../modules/roles/roles.openapi.js';
import '../../modules/organisation/organisation.openapi.js';
import '../../modules/device/device.openapi.js';
import '../../modules/vsdc/vsdc.openapi.js';
import '../../modules/settings/settings.openapi.js';
import '../../modules/dashboard/dashboard.openapi.js';
import '../../modules/reports/reports.openapi.js';
import '../../modules/purchases/purchases.openapi.js';
import '../../modules/cash/cash.openapi.js';
import '../../modules/users/users.openapi.js';
import '../../modules/rra/rra.openapi.js';
import '../../modules/rra-data/rraData.openapi.js';
import '../../modules/outbox/outbox.openapi.js';
import '../../modules/items/items.openapi.js';
import '../../modules/categories/categories.openapi.js';
import '../../modules/stock/stock.openapi.js';
import '../../modules/customers/customers.openapi.js';
import '../../modules/suppliers/suppliers.openapi.js';
import '../../modules/receipts/receipts.openapi.js';
import '../../modules/journal/journal.openapi.js';
import '../../modules/backups/backups.openapi.js';
import '../../modules/sales/sales.openapi.js';
import '../../modules/sales/proforma.openapi.js';
import '../../modules/printing/printers.openapi.js';
import '../../modules/pos/pos.openapi.js';
import '../../modules/service-mode/serviceMode.openapi.js';
import '../../modules/sales-orders/salesOrders.openapi.js';
import '../../modules/payments/payments.openapi.js';
import '../../modules/accounting/accounting.openapi.js';
import '../../modules/finance/finance.openapi.js';
import '../../modules/hr/hr.openapi.js';
import '../../modules/payroll/payroll.openapi.js';
import '../../modules/accounting/statements.openapi.js';
import '../../modules/imports/imports.openapi.js';

type OpenAPIObject = ReturnType<OpenApiGeneratorV3['generateDocument']>;
let cached: OpenAPIObject | undefined;

/** The OpenAPI 3.0 document for the whole API, generated from the same zod schemas the routes validate with. */
export function openApiDocument(): OpenAPIObject {
  cached ??= new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: '3.0.3',
    info: {
      title: `${config.CIS_NAME} API`,
      version: config.CIS_VERSION,
      description: [
        'REST API of the ERP-CMSR back office and POS.',
        '',
        '**Authentication:** `POST /api/v1/auth/login` returns a 15-minute access token (send it as `Authorization: Bearer <token>`) and sets a rotating refresh cookie.',
        '',
        '**Permissions:** every route outside `/auth` and `/health` requires a permission code; the required codes are listed on each operation (also as `x-permissions`). The Auditor role is read-only: any non-GET request from it returns 403.',
        '',
        '**Errors:** `{ "error": { "code", "message", "details?" } }`.',
      ].join('\n'),
    },
    servers: [{ url: '/', description: 'This server' }],
    tags: [
      { name: 'System', description: 'Health and service information' },
      { name: 'Auth', description: 'Sign-in, token refresh, PIN unlock' },
      { name: 'Roles & permissions', description: 'Roles, permission codes (CMSR-23)' },
      { name: 'Users', description: 'User accounts, roles and branch assignments (CMSR-24)' },
      { name: 'Organisation', description: 'Companies and branches (CMSR-19)' },
      { name: 'Devices', description: 'Devices and VSDC initialization (CMSR-19, CMSR-29)' },
      { name: 'Settings', description: 'CIS settings and tax rates (CMSR-20)' },
    ],
  });
  return cached;
}
