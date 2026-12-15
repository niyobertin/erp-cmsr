import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** CMSR-74: HR master data, attendance and leave. hr.manage sees national IDs; hr.view sees them masked; hr.self is for oneself. */
export const HR_READ_PERMISSIONS = [PERMISSIONS.HR_MANAGE, PERMISSIONS.HR_VIEW] as const;
export const HR_WRITE_PERMISSIONS = [PERMISSIONS.HR_MANAGE] as const;
export const HR_SELF_PERMISSIONS = [PERMISSIONS.HR_SELF, PERMISSIONS.HR_MANAGE] as const;

export const CONTRACT_TYPES = ['PERMANENT', 'FIXED_TERM', 'CASUAL'] as const;
export type ContractTypeName = (typeof CONTRACT_TYPES)[number];
export const LEAVE_TYPES = ['ANNUAL', 'SICK', 'MATERNITY', 'UNPAID'] as const;
export type LeaveTypeName = (typeof LEAVE_TYPES)[number];
export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type LeaveStatusName = (typeof LEAVE_STATUSES)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');
const optionalDay = z.preprocess(blank, day.optional());
const optionalText = (max: number) => z.preprocess(blank, z.string().trim().max(max).optional());
const nullableId = z.preprocess((value) => (value === '' ? null : value), z.string().uuid().nullable().optional());

export const departmentSchema = z.object({ name: z.string().trim().min(2, 'Enter the department name').max(80) });
export type DepartmentInput = z.output<typeof departmentSchema>;
export const updateDepartmentSchema = departmentSchema.extend({ active: z.boolean().optional() });

/** A Rwandan national ID has 16 digits; other documents (passports) are accepted as 6–20 letters and digits. */
const nationalId = z.preprocess(blank, z.string().trim().regex(/^[A-Za-z0-9]{6,20}$/, 'Use 6 to 20 letters and digits').optional());
export const employeeSchema = z.object({
  branchId: z.string().uuid('Choose the branch'),
  departmentId: nullableId,
  userId: nullableId,
  fullName: z.string().trim().min(3, 'Enter the full name').max(120),
  nationalId,
  phone: optionalText(20),
  email: z.preprocess(blank, z.string().trim().email('Enter a valid email').max(100).optional()),
  hireDate: day,
  position: z.string().trim().min(2, 'Enter the position').max(80),
});
export type EmployeeInput = z.output<typeof employeeSchema>;
export const updateEmployeeSchema = employeeSchema.extend({ active: z.boolean().optional() });
export type UpdateEmployeeInput = z.output<typeof updateEmployeeSchema>;
export const listEmployeesQuerySchema = z.object({
  q: optionalText(60),
  branchId: z.preprocess(blank, z.string().uuid().optional()),
  departmentId: z.preprocess(blank, z.string().uuid().optional()),
  active: z.preprocess((value) => (value === 'true' ? true : value === 'false' ? false : undefined), z.boolean().optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListEmployeesQuery = z.output<typeof listEmployeesQuerySchema>;

export const contractSchema = z.object({
  type: z.enum(CONTRACT_TYPES, { errorMap: () => ({ message: 'Choose the contract type' }) }),
  startDate: day,
  endDate: optionalDay,
  grossSalary: z.coerce.number().min(0, 'The salary cannot be negative').max(999_999_999_999.99),
});
export type ContractInput = z.output<typeof contractSchema>;
export const endContractSchema = z.object({ endDate: day });
export type EndContractInput = z.output<typeof endContractSchema>;

export const attendanceActionSchema = z.object({ employeeId: z.preprocess(blank, z.string().uuid().optional()) });
export type AttendanceAction = z.output<typeof attendanceActionSchema>;
export const listAttendanceQuerySchema = z.object({
  employeeId: z.preprocess(blank, z.string().uuid().optional()),
  branchId: z.preprocess(blank, z.string().uuid().optional()),
  from: optionalDay,
  to: optionalDay,
});
export type ListAttendanceQuery = z.output<typeof listAttendanceQuerySchema>;

export const leaveRequestSchema = z.object({
  employeeId: z.preprocess(blank, z.string().uuid().optional()),
  type: z.enum(LEAVE_TYPES, { errorMap: () => ({ message: 'Choose the leave type' }) }),
  fromDate: day,
  toDate: day,
  reason: optionalText(300),
});
export type LeaveRequestInput = z.output<typeof leaveRequestSchema>;
export const leaveDecisionSchema = z.object({ note: optionalText(300) });
export type LeaveDecisionInput = z.output<typeof leaveDecisionSchema>;
export const listLeaveQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(LEAVE_STATUSES).optional()),
  employeeId: z.preprocess(blank, z.string().uuid().optional()),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export type ListLeaveQuery = z.output<typeof listLeaveQuerySchema>;
export const saveEntitlementsSchema = z.object({
  entitlements: z.array(z.object({ type: z.enum(LEAVE_TYPES), days: z.number().int().min(0).max(366).nullable() })).min(1).max(4),
});
export type SaveEntitlementsInput = z.output<typeof saveEntitlementsSchema>;

/* ---------- DTOs ---------- */
export type DepartmentDto = { id: string; name: string; active: boolean; employeeCount: number };
export type ContractDto = { id: string; type: ContractTypeName; startDate: string; endDate: string | null; grossSalary: string; active: boolean };
export type LeaveBalanceDto = { type: LeaveTypeName; year: number; entitledDays: string | null; takenDays: string; remainingDays: string | null };
export type EmployeeRowDto = {
  id: string;
  fullName: string;
  position: string;
  branchId: string;
  branchName: string;
  departmentId: string | null;
  departmentName: string | null;
  hireDate: string;
  active: boolean;
  phone: string | null;
  email: string | null;
  /** "••••5678"; null when none is recorded. */
  nationalIdMasked: string | null;
  hasLogin: boolean;
  activeContract: ContractDto | null;
};
export type EmployeeDetailDto = EmployeeRowDto & {
  userId: string | null;
  /** Only for hr.manage. */
  nationalId: string | null;
  contracts: ContractDto[];
  leaveBalances: LeaveBalanceDto[];
};
export type EmployeeListDto = { data: EmployeeRowDto[]; total: number; page: number; pageSize: number };
export type AttendanceDto = { id: string; employeeId: string; employeeName: string; date: string; checkIn: string | null; checkOut: string | null; workedMinutes: number | null };
export type LeaveRequestDto = {
  id: string;
  employeeId: string;
  employeeName: string;
  type: LeaveTypeName;
  fromDate: string;
  toDate: string;
  days: string;
  reason: string | null;
  status: LeaveStatusName;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
};
export type LeaveEntitlementDto = { type: LeaveTypeName; days: number | null };
/** The signed-in user's own employee record, or null when the account is not linked to an employee. */
export type MyHrDto = { employee: EmployeeRowDto | null; today: AttendanceDto | null; balances: LeaveBalanceDto[] };
