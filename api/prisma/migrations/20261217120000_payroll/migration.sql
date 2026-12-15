-- CMSR-75: payroll runs, payslips and statutory rates.
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID');

CREATE TABLE "StatutoryRate" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "value" JSONB NOT NULL,
    "validFrom" DATE NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StatutoryRate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StatutoryRate_companyId_code_validFrom_key" ON "StatutoryRate"("companyId", "code", "validFrom");

CREATE TABLE "PayrollRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(6),
    "paidById" UUID,
    "paidAt" TIMESTAMPTZ(6),
    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PayrollRun_period_format" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
CREATE UNIQUE INDEX "PayrollRun_companyId_period_key" ON "PayrollRun"("companyId", "period");

CREATE TABLE "Payslip" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeName" VARCHAR(120) NOT NULL,
    "position" VARCHAR(80) NOT NULL,
    "baseSalary" DECIMAL(18,2) NOT NULL,
    "workingDays" INTEGER NOT NULL,
    "unpaidDays" DECIMAL(6,1) NOT NULL DEFAULT 0,
    "allowances" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "overtime" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherDeduction" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross" DECIMAL(18,2) NOT NULL,
    "lines" JSONB NOT NULL,
    "employerLines" JSONB NOT NULL,
    "netPay" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Payslip_runId_employeeId_key" ON "Payslip"("runId", "employeeId");
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An approved run is immutable: its payslips cannot change, and the run only moves DRAFT -> APPROVED -> PAID.
CREATE FUNCTION "payslip_guard"() RETURNS trigger AS $$
DECLARE run_status "PayrollStatus";
BEGIN
  SELECT "status" INTO run_status FROM "PayrollRun" WHERE "id" = COALESCE(OLD."runId", NEW."runId");
  IF run_status IS NOT NULL AND run_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Payslips of an approved payroll run cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Payslip_guard" BEFORE UPDATE OR DELETE ON "Payslip" FOR EACH ROW EXECUTE FUNCTION "payslip_guard"();

CREATE FUNCTION "payroll_run_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN RAISE EXCEPTION 'An approved payroll run cannot be deleted' USING ERRCODE = 'restrict_violation'; END IF;
    RETURN OLD;
  END IF;
  IF NEW."period" <> OLD."period" OR NEW."companyId" <> OLD."companyId" THEN RAISE EXCEPTION 'A payroll run keeps its period' USING ERRCODE = 'restrict_violation'; END IF;
  IF NEW."status" <> OLD."status" AND NOT ((OLD."status" = 'DRAFT' AND NEW."status" = 'APPROVED') OR (OLD."status" = 'APPROVED' AND NEW."status" = 'PAID')) THEN
    RAISE EXCEPTION 'Payroll run status cannot go from % to %', OLD."status", NEW."status" USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "PayrollRun_guard" BEFORE UPDATE OR DELETE ON "PayrollRun" FOR EACH ROW EXECUTE FUNCTION "payroll_run_guard"();
