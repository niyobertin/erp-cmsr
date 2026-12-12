import { z } from 'zod';
import { CASH_READ_PERMISSIONS, PERMISSIONS } from '@cmsr/shared';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const money = (example: string) => z.string().openapi({ example, description: 'RWF with 2 decimals (string)' });
const totals = z.object({
  openingFloat: money('50000.00'),
  cashSales: money('120000.00'),
  cashRefunds: money('0.00'),
  cashIn: money('10000.00'),
  cashOut: money('5000.00'),
  expectedCash: money('175000.00'),
  countedCash: money('174500.00').nullable(),
  variance: money('-500.00').nullable(),
  saleCount: z.number().int(),
  refundCount: z.number().int(),
  saleTotal: money('135600.00'),
  refundTotal: money('0.00'),
  payments: z.array(
    z.object({ methodCd: z.string(), methodName: z.string(), sales: money('120000.00'), refunds: money('0.00'), net: money('120000.00') }),
  ),
});
const shift = registry.register(
  'CashShift',
  z.object({
    id: z.string().uuid(),
    companyId: z.string().uuid(),
    branchId: z.string().uuid(),
    deviceId: z.string().uuid(),
    status: z.enum(['OPEN', 'CLOSED']),
    openedById: z.string().uuid(),
    openedByName: z.string().nullable(),
    closedById: z.string().uuid().nullable(),
    closedByName: z.string().nullable(),
    openedAt: z.string().datetime(),
    closedAt: z.string().datetime().nullable(),
    closingNote: z.string().nullable(),
    totals,
  }),
);
const movement = registry.register(
  'CashMovement',
  z.object({
    id: z.string().uuid(),
    shiftId: z.string().uuid(),
    type: z.enum(['IN', 'OUT']),
    amount: money('10000.00'),
    reason: z.string(),
    reference: z.string().nullable(),
    occurredAt: z.string().datetime(),
    createdById: z.string().uuid(),
    createdByName: z.string().nullable(),
  }),
);
const idParams = z.object({ id: z.string().uuid() });
const read = CASH_READ_PERMISSIONS;

documentRoute({
  method: 'get',
  path: '/api/v1/cash/shifts/current',
  tag: 'Cash',
  summary: 'The open cash shift of the branch',
  description: 'Null when no shift is open. Sale, refund and payment totals are computed from the approved invoices linked to the shift.',
  access: read,
  branchScoped: true,
  responses: { 200: { description: 'Open shift or null', schema: shift.nullable() } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/cash/shifts',
  tag: 'Cash',
  summary: 'Cash shifts of the branch',
  access: read,
  branchScoped: true,
  query: z.object({ status: z.enum(['OPEN', 'CLOSED']).optional(), page: z.number().optional(), pageSize: z.number().optional() }),
  responses: { 200: { description: 'Page of shifts', schema: z.object({ data: z.array(shift), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/cash/shifts/:id',
  tag: 'Cash',
  summary: 'One cash shift with its reconciliation totals',
  access: read,
  branchScoped: true,
  params: idParams,
  responses: { 200: { description: 'Shift', schema: shift }, 404: { description: 'SHIFT_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/cash/shifts',
  tag: 'Cash',
  summary: 'Open a cash shift on the device',
  description: 'Only one shift may be open per device. Requires an initialized device.',
  access: [PERMISSIONS.CASH_SHIFT],
  branchScoped: true,
  body: z.object({ openingFloat: z.number().nonnegative().optional(), note: z.string().optional() }),
  responses: {
    201: { description: 'Opened shift', schema: shift },
    409: { description: 'SHIFT_ALREADY_OPEN' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
documentRoute({
  method: 'post',
  path: '/api/v1/cash/shifts/:id/close',
  tag: 'Cash',
  summary: 'Close a shift with the counted cash',
  description: 'Expected cash and variance are computed server-side. A shift with a receipt still waiting for the VSDC cannot close.',
  access: [PERMISSIONS.CASH_SHIFT],
  branchScoped: true,
  params: idParams,
  body: z.object({ countedCash: z.number().nonnegative(), note: z.string().optional() }),
  responses: {
    200: { description: 'Closed shift', schema: shift },
    409: { description: 'SHIFT_ALREADY_CLOSED or SHIFT_HAS_PENDING_RECEIPTS' },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/cash/movements',
  tag: 'Cash',
  summary: 'Manual cash movements of the branch',
  access: read,
  branchScoped: true,
  query: z.object({ shiftId: z.string().uuid().optional(), page: z.number().optional(), pageSize: z.number().optional() }),
  responses: {
    200: { description: 'Page of movements', schema: z.object({ data: z.array(movement), page: z.number(), pageSize: z.number(), total: z.number() }) },
  },
});
documentRoute({
  method: 'post',
  path: '/api/v1/cash/movements',
  tag: 'Cash',
  summary: 'Record a cash deposit (IN) or withdrawal (OUT)',
  description: 'Requires an open shift. An OUT may not exceed the cash the drawer holds. Requires an initialized device.',
  access: [PERMISSIONS.CASH_MOVEMENT],
  branchScoped: true,
  body: z.object({
    type: z.enum(['IN', 'OUT']),
    amount: z.number().positive(),
    reason: z.string().min(3),
    reference: z.string().max(50).optional(),
  }),
  responses: {
    201: { description: 'Recorded movement', schema: movement },
    409: { description: 'SHIFT_NOT_OPEN' },
    422: { description: 'INSUFFICIENT_CASH' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
