import { Prisma } from '@prisma/client';
import {
  Decimal,
  LEAVE_TYPES,
  PERMISSIONS,
  toKigaliIsoDate,
  type AttendanceDto,
  type LeaveBalanceDto,
  type LeaveEntitlementDto,
  type LeaveRequestDto,
  type LeaveRequestInput,
  type LeaveDecisionInput,
  type ListAttendanceQuery,
  type ListLeaveQuery,
  type MyHrDto,
  type SaveEntitlementsInput,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { HrContext } from './hr.service.js';

/**
 * Attendance and leave (CMSR-74). Leave days count Monday to Friday between the two dates, both included. Entitlements are
 * company settings (none is hard-coded: check the labour law before go-live); a type without a number has no limit.
 * A request cannot overlap another pending or approved one; approval adds the days to the year's balance.
 */
const day = (date: Date) => date.toISOString().slice(0, 10);
const dayDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toDays = (value: Decimal.Value) => new Decimal(value).toFixed(1);

const hasManage = (ctx: HrContext) => ctx.held.has(PERMISSIONS.HR_MANAGE);

/** The employee a self-service call is about: the caller's own record, or anyone's for hr.manage. */
async function subjectOf(ctx: HrContext, employeeId?: string) {
  if (employeeId) {
    const employee = await prisma.employee.findFirst({ where: { id: employeeId, companyId: ctx.companyId, branchId: { in: ctx.branchIds } } });
    if (!employee) throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found');
    if (employee.userId !== ctx.userId && !hasManage(ctx)) throw new AppError(403, 'FORBIDDEN', 'You can only do this for yourself');
    return employee;
  }
  const own = await prisma.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });
  if (!own) throw new AppError(409, 'NO_EMPLOYEE_RECORD', 'Your login is not linked to an employee record: ask HR');
  return own;
}

/* ---------- entitlements ---------- */
export async function getEntitlements(companyId: string): Promise<LeaveEntitlementDto[]> {
  const rows = await prisma.leaveEntitlement.findMany({ where: { companyId } });
  return LEAVE_TYPES.map((type) => ({ type, days: rows.find((r) => r.type === type)?.days ?? null }));
}

export async function saveEntitlements(input: SaveEntitlementsInput, ctx: HrContext): Promise<LeaveEntitlementDto[]> {
  const before = await getEntitlements(ctx.companyId);
  await prisma.$transaction(async (tx) => {
    for (const { type, days } of input.entitlements) {
      await tx.leaveEntitlement.upsert({ where: { companyId_type: { companyId: ctx.companyId, type } }, create: { companyId: ctx.companyId, type, days }, update: { days } });
    }
    await auditService.record(tx, { userId: ctx.userId, action: 'SETTING_CHANGE', entity: 'LeaveEntitlement', entityId: ctx.companyId, before, after: input.entitlements, ip: ctx.ip });
  });
  return getEntitlements(ctx.companyId);
}

/* ---------- balances ---------- */
/** One row per leave type for the year: entitled (null = no limit), taken and what remains. */
export async function balancesOf(employeeId: string, companyId: string, year: number): Promise<LeaveBalanceDto[]> {
  const [entitlements, rows] = await Promise.all([getEntitlements(companyId), prisma.leaveBalance.findMany({ where: { employeeId, year } })]);
  return entitlements.map(({ type, days }) => {
    const taken = new Decimal(rows.find((r) => r.type === type)?.takenDays.toString() ?? 0);
    return { type, year, entitledDays: days === null ? null : toDays(days), takenDays: toDays(taken), remainingDays: days === null ? null : toDays(new Decimal(days).minus(taken)) };
  });
}

/** Monday–Friday days between two dates, both included. */
export function countLeaveDays(from: string, to: string): number {
  let count = 0;
  for (let d = dayDate(from); d <= dayDate(to); d = new Date(d.getTime() + 86_400_000)) {
    const weekday = d.getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

async function remainingFor(tx: Prisma.TransactionClient, companyId: string, employeeId: string, type: LeaveRequestInput['type'], year: number) {
  const entitlement = await tx.leaveEntitlement.findUnique({ where: { companyId_type: { companyId, type } } });
  if (!entitlement || entitlement.days === null) return null;
  const balance = await tx.leaveBalance.findUnique({ where: { employeeId_type_year: { employeeId, type, year } } });
  return new Decimal(entitlement.days).minus(balance?.takenDays.toString() ?? 0);
}

/* ---------- leave requests ---------- */
const toRequest = (row: Prisma.LeaveRequestGetPayload<{ include: { employee: { select: { fullName: true } } } }>): LeaveRequestDto => ({
  id: row.id,
  employeeId: row.employeeId,
  employeeName: row.employee.fullName,
  type: row.type,
  fromDate: day(row.fromDate),
  toDate: day(row.toDate),
  days: toDays(row.days.toString()),
  reason: row.reason,
  status: row.status,
  decidedAt: row.decidedAt?.toISOString() ?? null,
  decisionNote: row.decisionNote,
  createdAt: row.createdAt.toISOString(),
});
const withName = { employee: { select: { fullName: true } } } as const;

export async function createLeaveRequest(input: LeaveRequestInput, ctx: HrContext): Promise<LeaveRequestDto> {
  if (input.toDate < input.fromDate) throw new AppError(422, 'LEAVE_DATES_INVALID', 'The end date is before the start date', { field: 'toDate' });
  if (input.fromDate.slice(0, 4) !== input.toDate.slice(0, 4)) throw new AppError(422, 'LEAVE_SPANS_YEARS', 'Ask for each year separately: leave balances are kept per year', { field: 'toDate' });
  const days = countLeaveDays(input.fromDate, input.toDate);
  if (days === 0) throw new AppError(422, 'LEAVE_NO_WORKING_DAYS', 'These dates have no working days (Monday to Friday)', { field: 'fromDate' });
  const employee = await subjectOf(ctx, input.employeeId);
  if (!employee.active) throw new AppError(409, 'EMPLOYEE_INACTIVE', 'This employee is not active');
  const year = Number(input.fromDate.slice(0, 4));

  const row = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id" = ${employee.id}::uuid FOR UPDATE`;
    const clash = await tx.leaveRequest.findFirst({ where: { employeeId: employee.id, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: dayDate(input.toDate) }, toDate: { gte: dayDate(input.fromDate) } } });
    if (clash) throw new AppError(409, 'LEAVE_OVERLAP', `This overlaps a ${clash.status.toLowerCase()} request from ${day(clash.fromDate)} to ${day(clash.toDate)}`, { requestId: clash.id });
    const remaining = await remainingFor(tx, ctx.companyId, employee.id, input.type, year);
    if (remaining && remaining.lt(days)) throw new AppError(409, 'INSUFFICIENT_LEAVE', `Only ${toDays(Decimal.max(remaining, 0))} day(s) of ${input.type.toLowerCase()} leave left for ${year}`, { remaining: toDays(remaining) });
    const created = await tx.leaveRequest.create({
      data: { employeeId: employee.id, type: input.type, fromDate: dayDate(input.fromDate), toDate: dayDate(input.toDate), days: toDays(days), reason: input.reason ?? null, createdById: ctx.userId },
      include: withName,
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'LeaveRequest', entityId: created.id, after: { employeeId: employee.id, type: created.type, fromDate: input.fromDate, toDate: input.toDate, days }, ip: ctx.ip });
    return created;
  });
  return toRequest(row);
}

export async function decideLeave(id: string, decision: 'APPROVED' | 'REJECTED', input: LeaveDecisionInput, ctx: HrContext): Promise<LeaveRequestDto> {
  const row = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "LeaveRequest" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const request = await tx.leaveRequest.findFirst({ where: { id, employee: { companyId: ctx.companyId, branchId: { in: ctx.branchIds } } } });
    if (!request) throw new AppError(404, 'LEAVE_REQUEST_NOT_FOUND', 'Leave request not found');
    if (request.status !== 'PENDING') throw new AppError(409, 'LEAVE_ALREADY_DECIDED', `This request is already ${request.status.toLowerCase()}`);
    if (decision === 'APPROVED') {
      const year = request.fromDate.getUTCFullYear();
      const remaining = await remainingFor(tx, ctx.companyId, request.employeeId, request.type, year);
      if (remaining && remaining.lt(request.days.toString())) throw new AppError(409, 'INSUFFICIENT_LEAVE', `Only ${toDays(Decimal.max(remaining, 0))} day(s) left for ${year}`, { remaining: toDays(remaining) });
      const entitlement = await tx.leaveEntitlement.findUnique({ where: { companyId_type: { companyId: ctx.companyId, type: request.type } } });
      await tx.leaveBalance.upsert({
        where: { employeeId_type_year: { employeeId: request.employeeId, type: request.type, year } },
        create: { employeeId: request.employeeId, type: request.type, year, entitledDays: entitlement?.days ?? null, takenDays: request.days },
        update: { takenDays: { increment: request.days }, entitledDays: entitlement?.days ?? null },
      });
    }
    const updated = await tx.leaveRequest.update({ where: { id }, data: { status: decision, decidedById: ctx.userId, decidedAt: new Date(), decisionNote: input.note ?? null }, include: withName });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'LeaveRequest', entityId: id, before: { status: 'PENDING' }, after: { status: decision, note: input.note ?? null }, ip: ctx.ip });
    return updated;
  });
  return toRequest(row);
}

export async function listLeaveRequests(query: ListLeaveQuery, ctx: HrContext): Promise<LeaveRequestDto[]> {
  const own = hasManage(ctx) || ctx.held.has(PERMISSIONS.HR_VIEW) ? null : await prisma.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });
  const rows = await prisma.leaveRequest.findMany({
    where: {
      employee: { companyId: ctx.companyId, branchId: { in: ctx.branchIds } },
      ...(own ? { employeeId: own.id } : query.employeeId ? { employeeId: query.employeeId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.year ? { fromDate: { gte: dayDate(`${query.year}-01-01`), lte: dayDate(`${query.year}-12-31`) } } : {}),
    },
    include: withName,
    orderBy: [{ status: 'asc' }, { fromDate: 'desc' }],
    take: 500,
  });
  return rows.map(toRequest);
}

/* ---------- attendance ---------- */
const toAttendance = (row: Prisma.AttendanceGetPayload<{ include: { employee: { select: { fullName: true } } } }>): AttendanceDto => ({
  id: row.id,
  employeeId: row.employeeId,
  employeeName: row.employee.fullName,
  date: day(row.date),
  checkIn: row.checkIn?.toISOString() ?? null,
  checkOut: row.checkOut?.toISOString() ?? null,
  workedMinutes: row.checkIn && row.checkOut ? Math.round((row.checkOut.getTime() - row.checkIn.getTime()) / 60_000) : null,
});

export async function checkIn(employeeId: string | undefined, ctx: HrContext): Promise<AttendanceDto> {
  const employee = await subjectOf(ctx, employeeId);
  if (!employee.active) throw new AppError(409, 'EMPLOYEE_INACTIVE', 'This employee is not active');
  const date = dayDate(toKigaliIsoDate(new Date()));
  const row = await prisma.$transaction(async (tx) => {
    const existing = await tx.attendance.findUnique({ where: { employeeId_date: { employeeId: employee.id, date } } });
    if (existing?.checkIn) throw new AppError(409, 'ALREADY_CHECKED_IN', 'Already checked in today');
    const saved = await tx.attendance.upsert({ where: { employeeId_date: { employeeId: employee.id, date } }, create: { employeeId: employee.id, date, checkIn: new Date() }, update: { checkIn: new Date() }, include: withName });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Attendance', entityId: saved.id, after: { employeeId: employee.id, date: day(date), checkIn: saved.checkIn }, ip: ctx.ip });
    return saved;
  });
  return toAttendance(row);
}

export async function checkOut(employeeId: string | undefined, ctx: HrContext): Promise<AttendanceDto> {
  const employee = await subjectOf(ctx, employeeId);
  const date = dayDate(toKigaliIsoDate(new Date()));
  const row = await prisma.$transaction(async (tx) => {
    const existing = await tx.attendance.findUnique({ where: { employeeId_date: { employeeId: employee.id, date } } });
    if (!existing?.checkIn) throw new AppError(409, 'NOT_CHECKED_IN', 'Check in first');
    if (existing.checkOut) throw new AppError(409, 'ALREADY_CHECKED_OUT', 'Already checked out today');
    const saved = await tx.attendance.update({ where: { id: existing.id }, data: { checkOut: new Date() }, include: withName });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Attendance', entityId: saved.id, before: { checkOut: null }, after: { checkOut: saved.checkOut }, ip: ctx.ip });
    return saved;
  });
  return toAttendance(row);
}

export async function listAttendance(query: ListAttendanceQuery, ctx: HrContext): Promise<AttendanceDto[]> {
  const today = toKigaliIsoDate(new Date());
  const from = query.from ?? today;
  const to = query.to ?? from;
  const rows = await prisma.attendance.findMany({
    where: {
      date: { gte: dayDate(from), lte: dayDate(to) },
      employee: { companyId: ctx.companyId, branchId: query.branchId ? (ctx.branchIds.includes(query.branchId) ? query.branchId : '00000000-0000-0000-0000-000000000000') : { in: ctx.branchIds } },
      ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    },
    include: withName,
    orderBy: [{ date: 'desc' }, { employee: { fullName: 'asc' } }],
    take: 2000,
  });
  return rows.map(toAttendance);
}

/** The signed-in user's own record, today's attendance and leave balances (null employee when not linked). */
export async function myHr(ctx: HrContext, rowOf: (id: string) => Promise<MyHrDto['employee']>): Promise<MyHrDto> {
  const own = await prisma.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });
  if (!own) return { employee: null, today: null, balances: [] };
  const date = dayDate(toKigaliIsoDate(new Date()));
  const [employee, today, balances] = await Promise.all([
    rowOf(own.id),
    prisma.attendance.findUnique({ where: { employeeId_date: { employeeId: own.id, date } }, include: withName }),
    balancesOf(own.id, ctx.companyId, date.getUTCFullYear()),
  ]);
  return { employee, today: today ? toAttendance(today) : null, balances };
}
