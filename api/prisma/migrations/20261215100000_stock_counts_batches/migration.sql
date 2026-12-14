-- CMSR-47: batches / expiry (FEFO) and stock counts.
CREATE TABLE "StockBatch" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "itemId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "batchNo" VARCHAR(100) NOT NULL,
    "expiryDate" DATE,
    "qty" DECIMAL(13,3) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockBatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockBatch_itemId_warehouseId_batchNo_key" ON "StockBatch"("itemId", "warehouseId", "batchNo");
CREATE INDEX "StockBatch_warehouseId_expiryDate_idx" ON "StockBatch"("warehouseId", "expiryDate");
ALTER TABLE "StockBatch" ADD CONSTRAINT "StockBatch_qty_nonnegative" CHECK ("qty" >= 0);

CREATE TYPE "StockCountStatus" AS ENUM ('OPEN', 'POSTED');

CREATE TABLE "StockCount" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "countNo" INTEGER NOT NULL,
    "status" "StockCountStatus" NOT NULL DEFAULT 'OPEN',
    "note" VARCHAR(400),
    "snapshotAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID NOT NULL,
    "postedById" UUID,
    "postedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockCount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockCount_branchId_countNo_key" ON "StockCount"("branchId", "countNo");
CREATE INDEX "StockCount_companyId_branchId_status_idx" ON "StockCount"("companyId", "branchId", "status");

CREATE TABLE "StockCountLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "countId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "systemQty" DECIMAL(13,3) NOT NULL,
    "countedQty" DECIMAL(13,3),
    "expectedQty" DECIMAL(13,3),
    "difference" DECIMAL(13,3),
    "unitCost" DECIMAL(18,2),
    CONSTRAINT "StockCountLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockCountLine_countId_itemId_key" ON "StockCountLine"("countId", "itemId");
CREATE INDEX "StockCountLine_itemId_idx" ON "StockCountLine"("itemId");
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_countedQty_nonnegative" CHECK ("countedQty" IS NULL OR "countedQty" >= 0);
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "StockCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "StockCountSequence" (
    "branchId" UUID NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "StockCountSequence_pkey" PRIMARY KEY ("branchId")
);
