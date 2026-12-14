-- CMSR-66: customs import declarations pulled from the VSDC (/imports/selectImportItems).
CREATE TABLE "ImportItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "taskCd" VARCHAR(20) NOT NULL,
    "dclDe" CHAR(8) NOT NULL,
    "itemSeq" INTEGER NOT NULL,
    "dclNo" VARCHAR(40) NOT NULL,
    "hsCd" VARCHAR(20) NOT NULL,
    "itemName" VARCHAR(200) NOT NULL,
    "originCountry" VARCHAR(5),
    "exportCountry" VARCHAR(5),
    "pkg" DECIMAL(13,2),
    "pkgUnitCd" VARCHAR(5),
    "qty" DECIMAL(13,2) NOT NULL,
    "qtyUnitCd" VARCHAR(5),
    "totalWeight" DECIMAL(13,2),
    "netWeight" DECIMAL(13,2),
    "supplierName" VARCHAR(200),
    "agentName" VARCHAR(200),
    "fcurAmount" DECIMAL(18,2),
    "fcurCode" VARCHAR(5),
    "fcurRate" DECIMAL(18,2),
    "statusCd" CHAR(1) NOT NULL,
    "mappedItemId" UUID,
    "landedCost" DECIMAL(18,2),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ImportItem_companyId_taskCd_dclDe_itemSeq_key" ON "ImportItem"("companyId", "taskCd", "dclDe", "itemSeq");
CREATE INDEX "ImportItem_branchId_dclDe_idx" ON "ImportItem"("branchId", "dclDe");
CREATE INDEX "ImportItem_branchId_statusCd_idx" ON "ImportItem"("branchId", "statusCd");
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_statusCd_check" CHECK ("statusCd" IN ('1', '2', '3', '4'));
