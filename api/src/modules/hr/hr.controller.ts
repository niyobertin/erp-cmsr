import type { Request, Response } from 'express';
import type {
  AttendanceAction,
  ContractInput,
  DepartmentInput,
  EmployeeInput,
  EndContractInput,
  LeaveDecisionInput,
  LeaveRequestInput,
  ListAttendanceQuery,
  ListEmployeesQuery,
  ListLeaveQuery,
  SaveEntitlementsInput,
  UpdateEmployeeInput,
} from '@cmsr/shared';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as hr from './hr.service.js';
import * as leave from './leave.service.js';

const id = (req: Request) => req.params.id as string;
const ctxOf = async (req: Request): Promise<hr.HrContext> => ({
  userId: req.user!.id,
  companyId: requireCompany(tenantContext(req)),
  branchIds: req.user!.branchIds,
  held: await getRolePermissions(req.user!.roleId),
  ip: req.ip,
});

export const listDepartments = async (req: Request, res: Response) => void res.json({ data: await hr.listDepartments(await ctxOf(req)) });
export const createDepartment = async (req: Request, res: Response) => void res.status(201).json(await hr.createDepartment(req.body as DepartmentInput, await ctxOf(req)));
export const updateDepartment = async (req: Request, res: Response) => void res.json(await hr.updateDepartment(id(req), req.body as DepartmentInput & { active?: boolean }, await ctxOf(req)));
export const deleteDepartment = async (req: Request, res: Response) => {
  await hr.deleteDepartment(id(req), await ctxOf(req));
  res.status(204).end();
};

export const listEmployees = async (req: Request, res: Response) => void res.json(await hr.listEmployees(req.query as unknown as ListEmployeesQuery, await ctxOf(req)));
export const createEmployee = async (req: Request, res: Response) => void res.status(201).json(await hr.createEmployee(req.body as EmployeeInput, await ctxOf(req)));
export const getEmployee = async (req: Request, res: Response) => void res.json(await hr.getEmployee(id(req), await ctxOf(req)));
export const updateEmployee = async (req: Request, res: Response) => void res.json(await hr.updateEmployee(id(req), req.body as UpdateEmployeeInput, await ctxOf(req)));
export const deactivateEmployee = async (req: Request, res: Response) => void res.json(await hr.setEmployeeActive(id(req), false, await ctxOf(req)));
export const reactivateEmployee = async (req: Request, res: Response) => void res.json(await hr.setEmployeeActive(id(req), true, await ctxOf(req)));
export const createContract = async (req: Request, res: Response) => void res.status(201).json(await hr.createContract(id(req), req.body as ContractInput, await ctxOf(req)));
export const endContract = async (req: Request, res: Response) => void res.json(await hr.endContract(req.params.contractId as string, req.body as EndContractInput, await ctxOf(req)));

export const me = async (req: Request, res: Response) => {
  const ctx = await ctxOf(req);
  res.json(await leave.myHr(ctx, (employeeId) => hr.getEmployee(employeeId, ctx)));
};

export const checkIn = async (req: Request, res: Response) => void res.status(201).json(await leave.checkIn((req.body as AttendanceAction).employeeId, await ctxOf(req)));
export const checkOut = async (req: Request, res: Response) => void res.json(await leave.checkOut((req.body as AttendanceAction).employeeId, await ctxOf(req)));
export const listAttendance = async (req: Request, res: Response) => void res.json({ data: await leave.listAttendance(req.query as unknown as ListAttendanceQuery, await ctxOf(req)) });

export const createLeave = async (req: Request, res: Response) => void res.status(201).json(await leave.createLeaveRequest(req.body as LeaveRequestInput, await ctxOf(req)));
export const listLeave = async (req: Request, res: Response) => void res.json({ data: await leave.listLeaveRequests(req.query as unknown as ListLeaveQuery, await ctxOf(req)) });
export const decide = (decision: 'APPROVED' | 'REJECTED') => async (req: Request, res: Response) => void res.json(await leave.decideLeave(id(req), decision, req.body as LeaveDecisionInput, await ctxOf(req)));
export const getEntitlements = async (req: Request, res: Response) => void res.json({ data: await leave.getEntitlements((await ctxOf(req)).companyId) });
export const saveEntitlements = async (req: Request, res: Response) => void res.json({ data: await leave.saveEntitlements(req.body as SaveEntitlementsInput, await ctxOf(req)) });
