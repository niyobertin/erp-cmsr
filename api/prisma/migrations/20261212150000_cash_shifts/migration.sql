-- CMSR-68/69: cash shifts, manual cash movements and the invoice link used for reconciliation.
CREATE TYPE "CashShiftStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "CashMovementType" AS ENUM ('IN', 'OUT');

CREATE TABLE "CashShift" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "status" "CashShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openedById" UUID NOT NULL,
    "closedById" UUID,
    "openedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(6),
    "openingFloat" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "countedCash" DECIMAL(18,2),
    "expectedCash" DECIMAL(18,2),
    "variance" DECIMAL(18,2),
    "closingNote" VARCHAR(400),
    CONSTRAINT "CashShift_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashMovement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(50),
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID NOT NULL,
    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "SalesInvoice" ADD COLUMN "shiftId" UUID;

CREATE INDEX "CashShift_branchId_status_idx" ON "CashShift"("branchId", "status");
CREATE INDEX "CashShift_deviceId_status_idx" ON "CashShift"("deviceId", "status");
CREATE INDEX "CashShift_companyId_openedAt_idx" ON "CashShift"("companyId", "openedAt");
CREATE INDEX "CashMovement_shiftId_occurredAt_idx" ON "CashMovement"("shiftId", "occurredAt");
CREATE INDEX "CashMovement_branchId_occurredAt_idx" ON "CashMovement"("branchId", "occurredAt");
CREATE INDEX "SalesInvoice_shiftId_idx" ON "SalesInvoice"("shiftId");

-- A device can have at most one OPEN shift, even if two tills submit at the same moment.
CREATE UNIQUE INDEX "CashShift_one_open_per_device" ON "CashShift"("deviceId") WHERE "status" = 'OPEN';

ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_shiftId_fkey"
    FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
