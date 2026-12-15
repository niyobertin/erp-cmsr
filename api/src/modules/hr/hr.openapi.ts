import {
  CONTRACT_TYPES,
  HR_READ_PERMISSIONS,
  HR_SELF_PERMISSIONS,
  HR_WRITE_PERMISSIONS,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  attendanceActionSchema,
  contractSchema,
  departmentSchema,
  employeeSchema,
  endContractSchema,
  leaveDecisionSchema,
  leaveRequestSchema,
  listAttendanceQuerySchema,
  listEmployeesQuerySchema,
  listLeaveQuerySchema,
  saveEntitlementsSchema,
  updateDepartmentSchema,
  updateEmployeeSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const idParams = z.object({ id: z.string().uuid() });
const date = z.string().openapi({ example: '2026-12-15' });
const days = z.string().openapi({ example: '2.0' });

const department = registry.register('Department', z.object({ id: z.string().uuid(), name: z.string(), active: z.boolean(), employeeCount: z.number().int() }));
const contract = registry.register(
  'Contract',
  z.object({ id: z.string().uuid(), type: z.enum(CONTRACT_TYPES), startDate: date, endDate: date.nullable(), grossSalary: z.string().openapi({ example: '450000.00' }), active: z.boolean() }),
);
const balance = z.object({ type: z.enum(LEAVE_TYPES), year: z.number().int(), entitledDays: days.nullable(), takenDays: days, remainingDays: days.nullable() });
const employeeRow = z.object({
  id: z.string().uuid(),
  fullName: z.string(),
  position: z.string(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  departmentId: z.string().uuid().nullable(),
  departmentName: z.string().nullable(),
  hireDate: date,
  active: z.boolean(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  nationalIdMasked: z.string().nullable().openapi({ example: '••••5678' }),
  hasLogin: z.boolean(),
  activeContract: contract.nullable(),
});
const employee = registry.register(
  'EmployeeDetail',
  employeeRow.extend({
    userId: z.string().uuid().nullable(),
    nationalId: z.string().nullable().openapi({ description: 'Decrypted national ID; only for hr.manage, otherwise null' }),
    contracts: z.array(contract),
    leaveBalances: z.array(balance),
  }),
);
const attendance = registry.register(
  'Attendance',
  z.object({ id: z.string().uuid(), employeeId: z.string().uuid(), employeeName: z.string(), date, checkIn: z.string().datetime().nullable(), checkOut: z.string().datetime().nullable(), workedMinutes: z.number().int().nullable() }),
);
const leaveRequest = registry.register(
  'LeaveRequest',
  z.object({
    id: z.string().uuid(),
    employeeId: z.string().uuid(),
    employeeName: z.string(),
    type: z.enum(LEAVE_TYPES),
    fromDate: date,
    toDate: date,
    days,
    reason: z.string().nullable(),
    status: z.enum(LEAVE_STATUSES),
    decidedAt: z.string().datetime().nullable(),
    decisionNote: z.string().nullable(),
    createdAt: z.string().datetime(),
  }),
);
const entitlement = z.object({ type: z.enum(LEAVE_TYPES), days: z.number().int().nullable() });

const route = (method: 'get' | 'post' | 'put' | 'delete', path: string, summary: string, access: typeof HR_READ_PERMISSIONS | typeof HR_WRITE_PERMISSIONS | typeof HR_SELF_PERMISSIONS, extra: Record<string, unknown>, status: number, description: string, schema?: z.ZodTypeAny, note?: string) =>
  documentRoute({ method, path, tag: 'HR', summary, description: note, access, ...extra, responses: { [status]: schema ? { description, schema } : { description } } } as Parameters<typeof documentRoute>[0]);

route('get', '/api/v1/departments', 'List departments', HR_READ_PERMISSIONS, {}, 200, 'Departments with their active employee count', z.object({ data: z.array(department) }));
route('post', '/api/v1/departments', 'Create a department', HR_WRITE_PERMISSIONS, { body: departmentSchema }, 201, 'The department', department);
route('put', '/api/v1/departments/:id', 'Rename or switch off a department', HR_WRITE_PERMISSIONS, { params: idParams, body: updateDepartmentSchema }, 200, 'The department', department);
route('delete', '/api/v1/departments/:id', 'Delete an empty department', HR_WRITE_PERMISSIONS, { params: idParams }, 204, 'Deleted (409 DEPARTMENT_IN_USE when employees belong to it)');

route('get', '/api/v1/employees', 'List employees', HR_READ_PERMISSIONS, { query: listEmployeesQuerySchema }, 200, 'Employees with their active contract; national IDs masked', z.object({ data: z.array(employeeRow), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() }));
route('get', '/api/v1/employees/me', 'My HR record', HR_SELF_PERMISSIONS, {}, 200, 'The signed-in user\'s employee record, today\'s attendance and leave balances (employee is null when the login is not linked)', z.object({ employee: employee.nullable(), today: attendance.nullable(), balances: z.array(balance) }));
route('post', '/api/v1/employees', 'Create an employee', HR_WRITE_PERMISSIONS, { body: employeeSchema }, 201, 'The employee profile', employee, 'The national ID is encrypted with AES-256-GCM before it is stored and never appears in logs or the audit trail.');
route('get', '/api/v1/employees/:id', 'Employee profile', HR_READ_PERMISSIONS, { params: idParams }, 200, 'Profile with contract history and this year\'s leave balances', employee, 'nationalId is decrypted only for hr.manage.');
route('put', '/api/v1/employees/:id', 'Update an employee', HR_WRITE_PERMISSIONS, { params: idParams, body: updateEmployeeSchema }, 200, 'The employee profile', employee, 'Leave nationalId out to keep the stored one.');
route('post', '/api/v1/employees/:id/deactivate', 'Deactivate an employee', HR_WRITE_PERMISSIONS, { params: idParams }, 200, 'The employee profile (employees are never deleted)', employee);
route('post', '/api/v1/employees/:id/reactivate', 'Reactivate an employee', HR_WRITE_PERMISSIONS, { params: idParams }, 200, 'The employee profile', employee);
route('post', '/api/v1/employees/:id/contracts', 'Add a contract', HR_WRITE_PERMISSIONS, { params: idParams, body: contractSchema }, 201, 'The contract', contract, 'Only one contract may cover any day: 409 CONTRACT_OVERLAP otherwise. A fixed-term contract needs an end date.');
route('put', '/api/v1/employees/:id/contracts/:contractId/end', 'End a contract', HR_WRITE_PERMISSIONS, { params: idParams.extend({ contractId: z.string().uuid() }), body: endContractSchema }, 200, 'The contract', contract);

route('get', '/api/v1/attendance', 'Attendance sheet', HR_READ_PERMISSIONS, { query: listAttendanceQuerySchema }, 200, 'Check-ins and check-outs between from and to (default today)', z.object({ data: z.array(attendance) }));
route('post', '/api/v1/attendance/check-in', 'Check in', HR_SELF_PERMISSIONS, { body: attendanceActionSchema }, 201, 'Today\'s attendance', attendance, 'Own record; employeeId (someone else) needs hr.manage.');
route('post', '/api/v1/attendance/check-out', 'Check out', HR_SELF_PERMISSIONS, { body: attendanceActionSchema }, 200, 'Today\'s attendance', attendance, 'Own record; employeeId (someone else) needs hr.manage.');

route('get', '/api/v1/leave-requests', 'List leave requests', HR_SELF_PERMISSIONS, { query: listLeaveQuerySchema }, 200, 'Requests (people with only hr.self see their own)', z.object({ data: z.array(leaveRequest) }));
route('post', '/api/v1/leave-requests', 'Ask for leave', HR_SELF_PERMISSIONS, { body: leaveRequestSchema }, 201, 'The pending request', leaveRequest, 'Days count Monday to Friday. 409 LEAVE_OVERLAP when another pending or approved request overlaps; 409 INSUFFICIENT_LEAVE past the entitlement.');
route('post', '/api/v1/leave-requests/:id/approve', 'Approve leave', HR_WRITE_PERMISSIONS, { params: idParams, body: leaveDecisionSchema }, 200, 'The approved request; the days are added to the year\'s balance', leaveRequest);
route('post', '/api/v1/leave-requests/:id/reject', 'Reject leave', HR_WRITE_PERMISSIONS, { params: idParams, body: leaveDecisionSchema }, 200, 'The rejected request', leaveRequest);
route('get', '/api/v1/leave-entitlements', 'Leave entitlements', HR_READ_PERMISSIONS, {}, 200, 'Days per year for each leave type (null: no limit)', z.object({ data: z.array(entitlement) }));
route('put', '/api/v1/leave-entitlements', 'Set leave entitlements', HR_WRITE_PERMISSIONS, { body: saveEntitlementsSchema }, 200, 'The entitlements', z.object({ data: z.array(entitlement) }), 'Company setting. Check the current labour-law minimums before go-live; nothing is hard-coded.');
