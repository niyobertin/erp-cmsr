-- CMSR-46: inter-branch stock transfers (send 13 / receive 04).
CREATE TYPE "TransferStatus" AS ENUM ('SENT', 'RECEIVED', 'DISCREPANCY');

CREATE TABLE "StockTransfer" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "fromBranchId" UUID NOT NULL,
    "toBranchId" UUID NOT NULL,
    "fromWarehouseId" UUID NOT NULL,
    "toWarehouseId" UUID,
    "outMovementId" UUID NOT NULL,
    "inMovementId" UUID,
    "status" "TransferStatus" NOT NULL DEFAULT 'SENT',
    "note" VARCHAR(400),
    "createdById" UUID NOT NULL,
    "receivedById" UUID,
    "receivedAt" TIMESTAMPTZ(6),
    "seenOnRraAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockTransfer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockTransfer_outMovementId_key" ON "StockTransfer"("outMovementId");
CREATE UNIQUE INDEX "StockTransfer_inMovementId_key" ON "StockTransfer"("inMovementId");
CREATE INDEX "StockTransfer_companyId_fromBranchId_createdAt_idx" ON "StockTransfer"("companyId", "fromBranchId", "createdAt");
CREATE INDEX "StockTransfer_companyId_toBranchId_status_idx" ON "StockTransfer"("companyId", "toBranchId", "status");
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_different_branches" CHECK ("fromBranchId" <> "toBranchId");

CREATE TABLE "StockTransferLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "transferId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "sentQty" DECIMAL(13,3) NOT NULL,
    "receivedQty" DECIMAL(13,3),
    "unitCost" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "StockTransferLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StockTransferLine_transferId_itemId_key" ON "StockTransferLine"("transferId", "itemId");
CREATE INDEX "StockTransferLine_itemId_idx" ON "StockTransferLine"("itemId");
ALTER TABLE "StockTransferLine" ADD CONSTRAINT "StockTransferLine_qty_check" CHECK ("sentQty" > 0 AND ("receivedQty" IS NULL OR ("receivedQty" >= 0 AND "receivedQty" <= "sentQty")));
ALTER TABLE "StockTransferLine" ADD CONSTRAINT "StockTransferLine_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "StockTransfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockTransferLine" ADD CONSTRAINT "StockTransferLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
