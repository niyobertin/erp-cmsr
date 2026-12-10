-- CMSR-62: RRA incoming purchases inbox and full purchase records (lines, totals, VSDC sync).
-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('WAITING', 'APPROVED', 'CANCEL_REQUESTED', 'CANCELLED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "IncomingPurchaseStatus" AS ENUM ('NEW', 'ACCEPTED', 'REJECTED');

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "createdById" UUID,
ADD COLUMN     "deviceId" UUID,
ADD COLUMN     "invcNo" INTEGER,
ADD COLUMN     "orgInvcNo" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paymentTypeCd" VARCHAR(2) NOT NULL DEFAULT '01',
ADD COLUMN     "purchaseCode" VARCHAR(6),
ADD COLUMN     "purchaseTypeCd" CHAR(1) NOT NULL DEFAULT 'N',
ADD COLUMN     "receiptTypeCd" CHAR(1) NOT NULL DEFAULT 'P',
ADD COLUMN     "registrationType" CHAR(1) NOT NULL DEFAULT 'M',
ADD COLUMN     "remark" VARCHAR(400),
ADD COLUMN     "spplrBhfId" CHAR(2),
ADD COLUMN     "spplrInvcNo" INTEGER,
ADD COLUMN     "spplrSdcId" VARCHAR(20),
ADD COLUMN     "spplrTin" CHAR(9),
ADD COLUMN     "status" "PurchaseStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "supplierId" UUID,
ADD COLUMN     "syncError" VARCHAR(500),
ADD COLUMN     "syncStatus" "SyncStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "taxAmtA" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxAmtB" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxAmtC" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxAmtD" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxRtA" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxRtB" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxRtC" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxRtD" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxblAmtA" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxblAmtB" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxblAmtC" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxblAmtD" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totTaxAmt" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totTaxblAmt" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "warehouseId" UUID,
ADD COLUMN     "warehousedAt" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchaseId" UUID NOT NULL,
    "itemSeq" INTEGER NOT NULL,
    "itemId" UUID,
    "spplrItemCd" VARCHAR(20),
    "spplrItemClsCd" VARCHAR(10),
    "spplrItemNm" VARCHAR(200),
    "pkgUnitCd" VARCHAR(5),
    "pkg" DECIMAL(13,2) NOT NULL DEFAULT 0,
    "qtyUnitCd" VARCHAR(5),
    "qty" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "supplyAmt" DECIMAL(18,2) NOT NULL,
    "discountRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discountAmt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxTyCd" CHAR(1) NOT NULL,
    "taxableAmt" DECIMAL(18,2) NOT NULL,
    "taxAmt" DECIMAL(18,2) NOT NULL,
    "totalAmt" DECIMAL(18,2) NOT NULL,
    "expiryDate" DATE,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RraIncomingPurchase" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "spplrTin" CHAR(9) NOT NULL,
    "spplrBhfId" CHAR(2) NOT NULL,
    "spplrInvcNo" INTEGER NOT NULL,
    "spplrNm" VARCHAR(200),
    "salesDate" CHAR(8),
    "totAmt" DECIMAL(18,2) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "IncomingPurchaseStatus" NOT NULL DEFAULT 'NEW',
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(6),
    "decidedById" UUID,
    "reason" VARCHAR(400),
    "purchaseId" UUID,

    CONSTRAINT "RraIncomingPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseLine_itemId_idx" ON "PurchaseLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_purchaseId_itemSeq_key" ON "PurchaseLine"("purchaseId", "itemSeq");

-- CreateIndex
CREATE UNIQUE INDEX "RraIncomingPurchase_purchaseId_key" ON "RraIncomingPurchase"("purchaseId");

-- CreateIndex
CREATE INDEX "RraIncomingPurchase_companyId_branchId_status_receivedAt_idx" ON "RraIncomingPurchase"("companyId", "branchId", "status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RraIncomingPurchase_branchId_spplrTin_spplrBhfId_spplrInvcN_key" ON "RraIncomingPurchase"("branchId", "spplrTin", "spplrBhfId", "spplrInvcNo");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_deviceId_invcNo_key" ON "Purchase"("deviceId", "invcNo");

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RraIncomingPurchase" ADD CONSTRAINT "RraIncomingPurchase_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

