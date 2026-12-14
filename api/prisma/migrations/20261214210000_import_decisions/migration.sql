-- CMSR-67: mapping, landed cost, approval and cancellation of import declarations.
ALTER TABLE "ImportItem"
  ADD COLUMN "warehouseId" UUID,
  ADD COLUMN "unitConversion" DECIMAL(13,6),
  ADD COLUMN "remark" VARCHAR(200),
  ADD COLUMN "syncStatus" "SyncStatus",
  ADD COLUMN "syncError" VARCHAR(500);
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_landedCost_positive" CHECK ("landedCost" IS NULL OR "landedCost" > 0);
ALTER TABLE "ImportItem" ADD CONSTRAINT "ImportItem_unitConversion_positive" CHECK ("unitConversion" IS NULL OR "unitConversion" > 0);
