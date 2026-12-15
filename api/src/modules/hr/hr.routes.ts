import { Router } from 'express';
import {
  HR_READ_PERMISSIONS,
  HR_SELF_PERMISSIONS,
  HR_WRITE_PERMISSIONS,
  attendanceActionSchema,
  contractSchema,
  employeeSchema,
  endContractSchema,
  leaveDecisionSchema,
  leaveRequestSchema,
  listAttendanceQuerySchema,
  listEmployeesQuerySchema,
  listLeaveQuerySchema,
  saveEntitlementsSchema,
  updateDepartmentSchema,
  departmentSchema,
  updateEmployeeSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './hr.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...HR_READ_PERMISSIONS);
const write = () => requirePermission(...HR_WRITE_PERMISSIONS);
const self = () => requirePermission(...HR_SELF_PERMISSIONS);

/** /api/v1/departments (CMSR-74). */
export const departmentsRouter: Router = Router();
departmentsRouter.get('/', read(), controller.listDepartments);
departmentsRouter.post('/', write(), validate({ body: departmentSchema }), controller.createDepartment);
departmentsRouter.put('/:id', write(), validate({ params: idParams, body: updateDepartmentSchema }), controller.updateDepartment);
departmentsRouter.delete('/:id', write(), validate({ params: idParams }), controller.deleteDepartment);

/** /api/v1/employees: hr.view reads without national IDs, hr.manage reads and writes. */
export const employeesRouter: Router = Router();
employeesRouter.get('/', read(), validate({ query: listEmployeesQuerySchema }), controller.listEmployees);
employeesRouter.get('/me', self(), controller.me);
employeesRouter.post('/', write(), validate({ body: employeeSchema }), controller.createEmployee);
employeesRouter.get('/:id', read(), validate({ params: idParams }), controller.getEmployee);
employeesRouter.put('/:id', write(), validate({ params: idParams, body: updateEmployeeSchema }), controller.updateEmployee);
employeesRouter.post('/:id/deactivate', write(), validate({ params: idParams }), controller.deactivateEmployee);
employeesRouter.post('/:id/reactivate', write(), validate({ params: idParams }), controller.reactivateEmployee);
employeesRouter.post('/:id/contracts', write(), validate({ params: idParams, body: contractSchema }), controller.createContract);
employeesRouter.put('/:id/contracts/:contractId/end', write(), validate({ params: idParams.extend({ contractId: z.string().uuid() }), body: endContractSchema }), controller.endContract);

/** /api/v1/attendance: check in and out for oneself (hr.self) or anyone (hr.manage). */
export const attendanceRouter: Router = Router();
attendanceRouter.get('/', read(), validate({ query: listAttendanceQuerySchema }), controller.listAttendance);
attendanceRouter.post('/check-in', self(), validate({ body: attendanceActionSchema }), controller.checkIn);
attendanceRouter.post('/check-out', self(), validate({ body: attendanceActionSchema }), controller.checkOut);

/** /api/v1/leave-requests and /leave-entitlements. */
export const leaveRouter: Router = Router();
leaveRouter.get('/', self(), validate({ query: listLeaveQuerySchema }), controller.listLeave);
leaveRouter.post('/', self(), validate({ body: leaveRequestSchema }), controller.createLeave);
leaveRouter.post('/:id/approve', write(), validate({ params: idParams, body: leaveDecisionSchema }), controller.decide('APPROVED'));
leaveRouter.post('/:id/reject', write(), validate({ params: idParams, body: leaveDecisionSchema }), controller.decide('REJECTED'));
export const leaveEntitlementsRouter: Router = Router();
leaveEntitlementsRouter.get('/', read(), controller.getEntitlements);
leaveEntitlementsRouter.put('/', write(), validate({ body: saveEntitlementsSchema }), controller.saveEntitlements);
