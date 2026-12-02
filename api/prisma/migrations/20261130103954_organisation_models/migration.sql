-- CMSR-19 organisation: Company, Branch, Device.
-- Fiscal data is never deleted (AGENTS.md §5.14): foreign keys RESTRICT and rows are deactivated instead.

-- CreateTable
CREATE TABLE "Company" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tin" CHAR(9) NOT NULL,
    "legalName" TEXT NOT NULL,
    "tradeName" TEXT NOT NULL,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT NOT NULL,
    "addressLine3" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "logoUrl" TEXT,
    "vatRegistered" BOOLEAN NOT NULL DEFAULT true,
    "currency" TEXT NOT NULL DEFAULT 'RWF',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Company_tin_format" CHECK ("tin" ~ '^[0-9]{9}$')
);

-- CreateTable
CREATE TABLE "Branch" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "bhfId" CHAR(2) NOT NULL,
    "name" TEXT NOT NULL,
    "isHq" BOOLEAN NOT NULL DEFAULT false,
    "province" TEXT,
    "district" TEXT,
    "sector" TEXT,
    "location" TEXT,
    "managerName" TEXT,
    "managerTel" TEXT,
    "managerEmail" TEXT,
    "topMessage" VARCHAR(20),
    "bottomMessage" VARCHAR(20),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Branch_bhfId_format" CHECK ("bhfId" ~ '^[0-9]{2}$'),
    CONSTRAINT "Branch_hq_is_00" CHECK (NOT "isHq" OR "bhfId" = '00')
);

-- CreateTable
CREATE TABLE "Device" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branchId" UUID NOT NULL,
    "deviceSerial" VARCHAR(100) NOT NULL,
    "dvcId" VARCHAR(20),
    "sdcId" VARCHAR(12),
    "mrcNo" VARCHAR(11),
    "vsdcBaseUrl" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "initializedAt" TIMESTAMPTZ(6),
    "lastSaleInvcNo" INTEGER NOT NULL DEFAULT 0,
    "lastPchsInvcNo" INTEGER NOT NULL DEFAULT 0,
    "lastSaleRcptNo" INTEGER NOT NULL DEFAULT 0,
    "lastHealthOkAt" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Device_environment_check" CHECK ("environment" IN ('TEST', 'PRODUCTION'))
);

-- CreateIndex
CREATE UNIQUE INDEX "Company_tin_key" ON "Company"("tin");
CREATE INDEX "Branch_companyId_idx" ON "Branch"("companyId");
CREATE UNIQUE INDEX "Branch_companyId_bhfId_key" ON "Branch"("companyId", "bhfId");
CREATE INDEX "Device_branchId_idx" ON "Device"("branchId");
CREATE INDEX "Device_active_idx" ON "Device"("active");
CREATE UNIQUE INDEX "Device_branchId_deviceSerial_key" ON "Device"("branchId", "deviceSerial");

-- Exactly one HQ branch per company (Prisma cannot model partial indexes).
CREATE UNIQUE INDEX "Branch_one_hq_per_company" ON "Branch"("companyId") WHERE "isHq" = true;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Device" ADD CONSTRAINT "Device_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
