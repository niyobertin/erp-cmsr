import { Prisma } from '@prisma/client';
import {
  Decimal,
  PERMISSIONS,
  toKigaliIsoDate,
  type ContractDto,
  type ContractInput,
  type DepartmentDto,
  type DepartmentInput,
  type EmployeeDetailDto,
  type EmployeeInput,
  type EmployeeListDto,
  type EmployeeRowDto,
  type EndContractInput,
  type LeaveBalanceDto,
  type ListEmployeesQuery,
  type UpdateEmployeeInput,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { decryptField, encryptField, maskField } from '../../lib/fieldCrypto.js';
import { prisma } from '../../lib/prisma.js';
import { balancesOf } from './leave.service.js';

/**
 * HR master data (CMSR-74): departments, employees and contracts. National IDs are encrypted at rest and only decrypted
 * for hr.manage; everyone else sees "••••1234". Audit rows never carry an ID, only that one was set. Employees are
 * deactivated, never deleted. One contract at a time covers any day.
 */
export type HrContext = { userId: string; companyId: string; branchIds: string[]; held: ReadonlySet<string>; ip?: string };
type Tx = Prisma.TransactionClient;

export const canManage = (ctx: HrContext) => ctx.held.has(PERMISSIONS.HR_MANAGE);
const day = (date: Date) => date.toISOString().slice(0, 10);
const dayDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const money = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

/* ---------- departments ---------- */
export async function listDepartments(ctx: HrContext): Promise<DepartmentDto[]> {
  const rows = await prisma.department.findMany({ where: { companyId: ctx.companyId }, orderBy: { name: 'asc' }, include: { _count: { select: { employees: { where: { active: true } } } } } });
  return rows.map((row) => ({ id: row.id, name: row.name, active: row.active, employeeCount: row._count.employees }));
}

const nameTaken = () => new AppError(409, 'DEPARTMENT_NAME_TAKEN', 'A department with this name already exists', { field: 'name' });
export async function createDepartment(input: DepartmentInput, ctx: HrContext): Promise<DepartmentDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.department.create({ data: { companyId: ctx.companyId, name: input.name } });
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Department', entityId: row.id, after: { name: row.name }, ip: ctx.ip });
      return { id: row.id, name: row.name, active: row.active, employeeCount: 0 };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw nameTaken();
    throw error;
  }
}

export async function updateDepartment(id: string, input: DepartmentInput & { active?: boolean }, ctx: HrContext): Promise<DepartmentDto> {
  const before = await prisma.department.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!before) throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.department.update({ where: { id }, data: { name: input.name, ...(input.active === undefined ? {} : { active: input.active }) } });
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Department', entityId: id, before: { name: before.name, active: before.active }, after: { name: row.name, active: row.active }, ip: ctx.ip });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw nameTaken();
    throw error;
  }
  return (await listDepartments(ctx)).find((row) => row.id === id)!;
}

export async function deleteDepartment(id: string, ctx: HrContext): Promise<void> {
  const row = await prisma.department.findFirst({ where: { id, companyId: ctx.companyId }, include: { _count: { select: { employees: true } } } });
  if (!row) throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
  if (row._count.employees > 0) throw new AppError(409, 'DEPARTMENT_IN_USE', 'Employees belong to this department: move them first, or deactivate the department');
  await prisma.$transaction(async (tx) => {
    await tx.department.delete({ where: { id } });
    await auditService.record(tx, { userId: ctx.userId, action: 'CANCEL', entity: 'Department', entityId: id, before: { name: row.name }, ip: ctx.ip });
  });
}

/* ---------- contracts ---------- */
const isActive = (contract: { startDate: Date; endDate: Date | null }, today: string) => day(contract.startDate) <= today && (contract.endDate === null || day(contract.endDate) >= today);
const toContract = (contract: Prisma.ContractGetPayload<object>, today: string): ContractDto => ({
  id: contract.id,
  type: contract.type,
  startDate: day(contract.startDate),
  endDate: contract.endDate ? day(contract.endDate) : null,
  grossSalary: money(contract.grossSalary.toString()),
  active: isActive(contract, today),
});

/** The contract covering today, if any. */
export const activeContractOf = (contracts: Prisma.ContractGetPayload<object>[], today = toKigaliIsoDate(new Date())) => contracts.find((c) => isActive(c, today)) ?? null;

export async function createContract(employeeId: string, input: ContractInput, ctx: HrContext): Promise<ContractDto> {
  if (input.endDate && input.endDate < input.startDate) throw new AppError(422, 'CONTRACT_DATES_INVALID', 'The end date is before the start date', { field: 'endDate' });
  if (input.type === 'FIXED_TERM' && !input.endDate) throw new AppError(422, 'END_DATE_REQUIRED', 'A fixed-term contract needs an end date', { field: 'endDate' });
  const created = await prisma.$transaction(async (tx) => {
    // The employee row is the lock: two contracts for the same person are made one after the other.
    await tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id" = ${employeeId}::uuid AND "companyId" = ${ctx.companyId}::uuid FOR UPDATE`;
    const employee = await tx.employee.findFirst({ where: { id: employeeId, companyId: ctx.companyId, branchId: { in: ctx.branchIds } } });
    if (!employee) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
    const existing = await tx.contract.findMany({ where: { employeeId } });
    const clash = existing.find((c) => day(c.startDate) <= (input.endDate ?? '9999-12-31') && input.startDate <= (c.endDate ? day(c.endDate) : '9999-12-31'));
    if (clash) {
      throw new AppError(409, 'CONTRACT_OVERLAP', `The employee already has a contract from ${day(clash.startDate)}${clash.endDate ? ` to ${day(clash.endDate)}` : ''}: end it before this one starts`, { contractId: clash.id });
    }
    const row = await tx.contract.create({ data: { employeeId, type: input.type, startDate: dayDate(input.startDate), endDate: input.endDate ? dayDate(input.endDate) : null, grossSalary: money(input.grossSalary), createdById: ctx.userId } });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Contract', entityId: row.id, after: { employeeId, type: row.type, startDate: input.startDate, endDate: input.endDate ?? null, grossSalary: money(input.grossSalary) }, ip: ctx.ip });
    return row;
  });
  return toContract(created, toKigaliIsoDate(new Date()));
}

export async function endContract(contractId: string, input: EndContractInput, ctx: HrContext): Promise<ContractDto> {
  const contract = await prisma.contract.findFirst({ where: { id: contractId, employee: { companyId: ctx.companyId, branchId: { in: ctx.branchIds } } } });
  if (!contract) throw new AppError(404, 'CONTRACT_NOT_FOUND', 'Contract not found');
  if (input.endDate < day(contract.startDate)) throw new AppError(422, 'CONTRACT_DATES_INVALID', 'The end date is before the start date', { field: 'endDate' });
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.contract.update({ where: { id: contractId }, data: { endDate: dayDate(input.endDate) } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Contract', entityId: contractId, before: { endDate: contract.endDate ? day(contract.endDate) : null }, after: { endDate: input.endDate }, ip: ctx.ip });
    return updated;
  });
  return toContract(row, toKigaliIsoDate(new Date()));
}

/* ---------- employees ---------- */
type Row = Prisma.EmployeeGetPayload<{ include: { contracts: true; department: true } }>;
const include = { contracts: true, department: true } satisfies Prisma.EmployeeInclude;

async function branchNames(ids: string[]): Promise<Map<string, string>> {
  return new Map((await prisma.branch.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));
}

function toRow(row: Row, branches: Map<string, string>): EmployeeRowDto {
  const today = toKigaliIsoDate(new Date());
  const active = activeContractOf(row.contracts, today);
  return {
    id: row.id,
    fullName: row.fullName,
    position: row.position,
    branchId: row.branchId,
    branchName: branches.get(row.branchId) ?? '',
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? null,
    hireDate: day(row.hireDate),
    active: row.active,
    phone: row.phone,
    email: row.email,
    nationalIdMasked: row.nationalIdHint ? `••••${row.nationalIdHint}` : null,
    hasLogin: row.userId !== null,
    activeContract: active ? toContract(active, today) : null,
  };
}

export async function listEmployees(query: ListEmployeesQuery, ctx: HrContext): Promise<EmployeeListDto> {
  const where: Prisma.EmployeeWhereInput = {
    companyId: ctx.companyId,
    branchId: query.branchId ? (ctx.branchIds.includes(query.branchId) ? query.branchId : '00000000-0000-0000-0000-000000000000') : { in: ctx.branchIds },
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.active === undefined ? {} : { active: query.active }),
    ...(query.q ? { OR: [{ fullName: { contains: query.q, mode: 'insensitive' } }, { position: { contains: query.q, mode: 'insensitive' } }, { phone: { contains: query.q } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.employee.findMany({ where, include, orderBy: [{ active: 'desc' }, { fullName: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.employee.count({ where }),
  ]);
  const branches = await branchNames([...new Set(rows.map((r) => r.branchId))]);
  return { data: rows.map((row) => toRow(row, branches)), total, page: query.page, pageSize: query.pageSize };
}

async function load(id: string, ctx: HrContext): Promise<Row> {
  const row = await prisma.employee.findFirst({ where: { id, companyId: ctx.companyId, branchId: { in: ctx.branchIds } }, include });
  if (!row) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
  return row;
}

export async function getEmployee(id: string, ctx: HrContext, year = Number(toKigaliIsoDate(new Date()).slice(0, 4))): Promise<EmployeeDetailDto> {
  const row = await load(id, ctx);
  const branches = await branchNames([row.branchId]);
  const balances: LeaveBalanceDto[] = await balancesOf(row.id, row.companyId, year);
  const today = toKigaliIsoDate(new Date());
  return {
    ...toRow(row, branches),
    userId: row.userId,
    // Decrypted only for hr.manage; the audit trail never holds it.
    nationalId: canManage(ctx) && row.nationalIdEnc ? decryptField(row.nationalIdEnc) : null,
    contracts: [...row.contracts].sort((a, b) => day(b.startDate).localeCompare(day(a.startDate))).map((c) => toContract(c, today)),
    leaveBalances: balances,
  };
}

async function checkLinks(tx: Tx, input: EmployeeInput, ctx: HrContext, employeeId?: string) {
  if (!ctx.branchIds.includes(input.branchId)) throw new AppError(403, 'BRANCH_FORBIDDEN', 'You are not assigned to this branch', { field: 'branchId' });
  const branch = await tx.branch.findFirst({ where: { id: input.branchId, companyId: ctx.companyId } });
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found', { field: 'branchId' });
  if (input.departmentId) {
    const department = await tx.department.findFirst({ where: { id: input.departmentId, companyId: ctx.companyId } });
    if (!department) throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found', { field: 'departmentId' });
  }
  if (input.userId) {
    const user = await tx.user.findFirst({ where: { id: input.userId, companyId: ctx.companyId } });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Login account not found', { field: 'userId' });
    const taken = await tx.employee.findFirst({ where: { userId: input.userId, ...(employeeId ? { NOT: { id: employeeId } } : {}) } });
    if (taken) throw new AppError(409, 'USER_ALREADY_LINKED', `This login already belongs to ${taken.fullName}`, { field: 'userId' });
  }
}

const idFields = (plain: string | undefined) => (plain ? { nationalIdEnc: encryptField(plain), nationalIdHint: plain.slice(-4) } : {});

export async function createEmployee(input: EmployeeInput, ctx: HrContext): Promise<EmployeeDetailDto> {
  const id = await prisma.$transaction(async (tx) => {
    await checkLinks(tx, input, ctx);
    const row = await tx.employee.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        departmentId: input.departmentId ?? null,
        userId: input.userId ?? null,
        fullName: input.fullName,
        phone: input.phone ?? null,
        email: input.email ?? null,
        hireDate: dayDate(input.hireDate),
        position: input.position,
        ...idFields(input.nationalId),
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'Employee',
      entityId: row.id,
      after: { fullName: row.fullName, position: row.position, branchId: row.branchId, departmentId: row.departmentId, hireDate: input.hireDate, nationalId: input.nationalId ? '[encrypted]' : null },
      ip: ctx.ip,
    });
    return row.id;
  });
  return getEmployee(id, ctx);
}

export async function updateEmployee(id: string, input: UpdateEmployeeInput, ctx: HrContext): Promise<EmployeeDetailDto> {
  const before = await load(id, ctx);
  await prisma.$transaction(async (tx) => {
    await checkLinks(tx, input, ctx, id);
    const row = await tx.employee.update({
      where: { id },
      data: {
        branchId: input.branchId,
        departmentId: input.departmentId ?? null,
        userId: input.userId ?? null,
        fullName: input.fullName,
        phone: input.phone ?? null,
        email: input.email ?? null,
        hireDate: dayDate(input.hireDate),
        position: input.position,
        ...(input.active === undefined ? {} : { active: input.active }),
        ...idFields(input.nationalId), // left as it is when none is sent
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Employee',
      entityId: id,
      before: { fullName: before.fullName, position: before.position, branchId: before.branchId, departmentId: before.departmentId, active: before.active, nationalId: before.nationalIdEnc ? '[encrypted]' : null },
      after: { fullName: row.fullName, position: row.position, branchId: row.branchId, departmentId: row.departmentId, active: row.active, nationalId: input.nationalId ? '[encrypted, changed]' : row.nationalIdEnc ? '[encrypted]' : null },
      ip: ctx.ip,
    });
  });
  return getEmployee(id, ctx);
}

/** Employees are switched off, never deleted. Deactivating ends today's open contract nowhere: that is a separate, dated decision. */
export async function setEmployeeActive(id: string, active: boolean, ctx: HrContext): Promise<EmployeeDetailDto> {
  const before = await load(id, ctx);
  await prisma.$transaction(async (tx) => {
    await tx.employee.update({ where: { id }, data: { active } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Employee', entityId: id, before: { active: before.active }, after: { active }, ip: ctx.ip });
  });
  return getEmployee(id, ctx);
}

export { maskField };
