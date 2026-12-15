-- CMSR-74: HR master data, attendance and leave.
CREATE TYPE "ContractType" AS ENUM ('PERMANENT', 'FIXED_TERM', 'CASUAL');
CREATE TYPE "LeaveType" AS ENUM ('ANNUAL', 'SICK', 'MATERNITY', 'UNPAID');
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TABLE "Department" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Department_companyId_name_key" ON "Department"("companyId", "name");

CREATE TABLE "Employee" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "departmentId" UUID,
    "userId" UUID,
    "fullName" VARCHAR(120) NOT NULL,
    "nationalIdEnc" TEXT,
    "nationalIdHint" VARCHAR(4),
    "phone" VARCHAR(20),
    "email" VARCHAR(100),
    "hireDate" DATE NOT NULL,
    "position" VARCHAR(80) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Employee_userId_key" ON "Employee"("userId");
CREATE INDEX "Employee_companyId_active_fullName_idx" ON "Employee"("companyId", "active", "fullName");
CREATE INDEX "Employee_branchId_idx" ON "Employee"("branchId");
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Employees are deactivated, never deleted: contracts, attendance and leave refer to them.
CREATE FUNCTION "employee_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Employees are deactivated, never deleted' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Employee_no_delete" BEFORE DELETE ON "Employee" FOR EACH ROW EXECUTE FUNCTION "employee_no_delete"();

CREATE TABLE "Contract" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employeeId" UUID NOT NULL,
    "type" "ContractType" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "grossSalary" DECIMAL(18,2) NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Contract_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate"),
    CONSTRAINT "Contract_salary_positive" CHECK ("grossSalary" >= 0)
);
CREATE INDEX "Contract_employeeId_startDate_idx" ON "Contract"("employeeId", "startDate");
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Attendance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "checkIn" TIMESTAMPTZ(6),
    "checkOut" TIMESTAMPTZ(6),
    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Attendance_order" CHECK ("checkOut" IS NULL OR ("checkIn" IS NOT NULL AND "checkOut" >= "checkIn"))
);
CREATE UNIQUE INDEX "Attendance_employeeId_date_key" ON "Attendance"("employeeId", "date");
CREATE INDEX "Attendance_date_idx" ON "Attendance"("date");
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "LeaveEntitlement" (
    "companyId" UUID NOT NULL,
    "type" "LeaveType" NOT NULL,
    "days" INTEGER,
    CONSTRAINT "LeaveEntitlement_pkey" PRIMARY KEY ("companyId", "type")
);

CREATE TABLE "LeaveBalance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employeeId" UUID NOT NULL,
    "type" "LeaveType" NOT NULL,
    "year" INTEGER NOT NULL,
    "entitledDays" DECIMAL(6,1),
    "takenDays" DECIMAL(6,1) NOT NULL DEFAULT 0,
    CONSTRAINT "LeaveBalance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LeaveBalance_taken_nonnegative" CHECK ("takenDays" >= 0)
);
CREATE UNIQUE INDEX "LeaveBalance_employeeId_type_year_key" ON "LeaveBalance"("employeeId", "type", "year");
ALTER TABLE "LeaveBalance" ADD CONSTRAINT "LeaveBalance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employeeId" UUID NOT NULL,
    "type" "LeaveType" NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "days" DECIMAL(6,1) NOT NULL,
    "reason" VARCHAR(300),
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ(6),
    "decisionNote" VARCHAR(300),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LeaveRequest_dates" CHECK ("toDate" >= "fromDate"),
    CONSTRAINT "LeaveRequest_days_positive" CHECK ("days" > 0)
);
CREATE INDEX "LeaveRequest_employeeId_status_idx" ON "LeaveRequest"("employeeId", "status");
CREATE INDEX "LeaveRequest_status_fromDate_idx" ON "LeaveRequest"("status", "fromDate");
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
