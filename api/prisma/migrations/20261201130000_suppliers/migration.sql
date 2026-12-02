-- CMSR-41: supplier master and supplier -> item mapping (RRA purchases map automatically after the first time).
CREATE TABLE "Supplier" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "tin" CHAR(9),
    "name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(20),
    "email" VARCHAR(100),
    "address" VARCHAR(300),
    "paymentTermDays" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Supplier_tin_format" CHECK ("tin" IS NULL OR "tin" ~ '^[0-9]{9}$'),
    CONSTRAINT "Supplier_paymentTermDays_positive" CHECK ("paymentTermDays" >= 0)
);
CREATE INDEX "Supplier_companyId_active_name_idx" ON "Supplier"("companyId", "active", "name");
-- One supplier per TIN and company (findOrCreateByTin relies on it: INSERT ... ON CONFLICT DO NOTHING).
CREATE UNIQUE INDEX "Supplier_companyId_tin_key" ON "Supplier"("companyId", "tin") WHERE "tin" IS NOT NULL;
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SupplierItemMap" (
    "supplierId" UUID NOT NULL,
    "supplierItemCd" VARCHAR(20) NOT NULL,
    "itemId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupplierItemMap_pkey" PRIMARY KEY ("supplierId", "supplierItemCd")
);
CREATE INDEX "SupplierItemMap_itemId_idx" ON "SupplierItemMap"("itemId");
ALTER TABLE "SupplierItemMap" ADD CONSTRAINT "SupplierItemMap_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierItemMap" ADD CONSTRAINT "SupplierItemMap_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
