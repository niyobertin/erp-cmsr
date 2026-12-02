-- CMSR-34: item catalogue with automatic RRA itemCd.

-- The dashboard's per-branch stock placeholder keeps its data under a new name (step 21 replaces it).
ALTER TABLE "Item" RENAME TO "BranchStockItem";
ALTER TABLE "BranchStockItem" RENAME CONSTRAINT "Item_pkey" TO "BranchStockItem_pkey";

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('RAW_MATERIAL', 'FINISHED_PRODUCT', 'SERVICE');
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "Item" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "itemCd" VARCHAR(20) NOT NULL,
    "itemClsCd" VARCHAR(10) NOT NULL,
    "itemTyCd" "ProductType" NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "standardName" VARCHAR(200),
    "categoryId" UUID,
    "originCountry" VARCHAR(5) NOT NULL,
    "pkgUnitCd" VARCHAR(5) NOT NULL,
    "qtyUnitCd" VARCHAR(5) NOT NULL,
    "taxTyCd" CHAR(1) NOT NULL,
    "barcode" VARCHAR(20),
    "batchNo" VARCHAR(10),
    "defaultPrice" DECIMAL(18,2) NOT NULL,
    "priceL1" DECIMAL(18,2),
    "priceL2" DECIMAL(18,2),
    "priceL3" DECIMAL(18,2),
    "priceL4" DECIMAL(18,2),
    "priceL5" DECIMAL(18,2),
    "costPrice" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "safetyQty" DECIMAL(13,2),
    "trackExpiry" BOOLEAN NOT NULL DEFAULT false,
    "insuranceApplicable" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "syncStatus" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "firstSentAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id"),
    -- Database-level guards for the rules the API also validates (RRA #27).
    CONSTRAINT "Item_defaultPrice_positive" CHECK ("defaultPrice" > 0),
    CONSTRAINT "Item_taxTyCd_check" CHECK ("taxTyCd" IN ('A', 'B', 'C', 'D')),
    CONSTRAINT "Item_service_no_expiry" CHECK ("itemTyCd" <> 'SERVICE' OR NOT "trackExpiry")
);

CREATE TABLE "ItemSequence" (
    "companyId" UUID NOT NULL,
    "prefix" VARCHAR(13) NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ItemSequence_pkey" PRIMARY KEY ("companyId", "prefix")
);

-- CreateIndex
CREATE UNIQUE INDEX "Item_companyId_itemCd_key" ON "Item"("companyId", "itemCd");
CREATE UNIQUE INDEX "Item_companyId_barcode_key" ON "Item"("companyId", "barcode");
CREATE INDEX "Item_companyId_active_name_idx" ON "Item"("companyId", "active", "name");
CREATE INDEX "Item_companyId_categoryId_idx" ON "Item"("companyId", "categoryId");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- itemCd never changes once created (RRA #27, #60). The API never sends it in an update; this
-- trigger makes the rule hold for every writer.
CREATE FUNCTION "item_itemcd_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."itemCd" IS DISTINCT FROM OLD."itemCd" THEN
    RAISE EXCEPTION 'itemCd is read-only once created' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Item_itemCd_immutable" BEFORE UPDATE OF "itemCd" ON "Item"
  FOR EACH ROW EXECUTE FUNCTION "item_itemcd_immutable"();

-- Items are deactivated, never deleted (AGENTS §5.14).
CREATE FUNCTION "item_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Items cannot be deleted; deactivate them instead' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Item_no_delete" BEFORE DELETE ON "Item"
  FOR EACH ROW EXECUTE FUNCTION "item_no_delete"();
