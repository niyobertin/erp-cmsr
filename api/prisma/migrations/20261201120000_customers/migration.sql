-- CMSR-38: customer master with RRA TIN lookup and backup (/branches/saveBrancheCustomers, RRA #62).
CREATE TABLE "Customer" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "custNo" VARCHAR(9) NOT NULL,
    "tin" CHAR(9),
    "name" VARCHAR(60) NOT NULL,
    "mobile" VARCHAR(20),
    "email" VARCHAR(50),
    "address" VARCHAR(300),
    "isBusiness" BOOLEAN NOT NULL DEFAULT false,
    "priceGroup" INTEGER,
    "creditLimit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paymentTermDays" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "syncStatus" "SyncStatus" DEFAULT 'PENDING',
    "syncError" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Customer_custNo_format" CHECK ("custNo" ~ '^[0-9]{9}$'),
    CONSTRAINT "Customer_tin_format" CHECK ("tin" IS NULL OR "tin" ~ '^[0-9]{9}$'),
    CONSTRAINT "Customer_business_has_tin" CHECK (NOT "isBusiness" OR "tin" IS NOT NULL),
    CONSTRAINT "Customer_priceGroup_range" CHECK ("priceGroup" IS NULL OR "priceGroup" BETWEEN 1 AND 5),
    CONSTRAINT "Customer_creditLimit_positive" CHECK ("creditLimit" >= 0),
    CONSTRAINT "Customer_paymentTermDays_positive" CHECK ("paymentTermDays" >= 0)
);

CREATE UNIQUE INDEX "Customer_companyId_custNo_key" ON "Customer"("companyId", "custNo");
CREATE INDEX "Customer_companyId_active_name_idx" ON "Customer"("companyId", "active", "name");
CREATE INDEX "Customer_companyId_mobile_idx" ON "Customer"("companyId", "mobile");
-- One customer per TIN and company.
CREATE UNIQUE INDEX "Customer_companyId_tin_key" ON "Customer"("companyId", "tin") WHERE "tin" IS NOT NULL;

ALTER TABLE "Customer" ADD CONSTRAINT "Customer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CustomerSequence" (
    "companyId" UUID NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "CustomerSequence_pkey" PRIMARY KEY ("companyId")
);
