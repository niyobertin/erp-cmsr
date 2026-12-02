-- DropForeignKey
ALTER TABLE "Category" DROP CONSTRAINT "Category_parentId_fkey";

-- DropForeignKey
ALTER TABLE "Item" DROP CONSTRAINT "Item_categoryId_fkey";

-- Keep the CMSR-26 picker indexes. This migration originally removed them by
-- mistake; recreate them so code-prefix and fuzzy item-class searches stay fast.
CREATE INDEX IF NOT EXISTS "ItemClass_code_pattern_idx" ON "ItemClass" ("code" varchar_pattern_ops);
CREATE INDEX IF NOT EXISTS "ItemClass_name_trgm_idx" ON "ItemClass" USING GIN ("name" gin_trgm_ops);

-- DropIndex
DROP INDEX "SalesInvoice_printedOnPrinterId_idx";

-- CreateTable
CREATE TABLE "RefundLog" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "justification" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "approvedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RefundLog_invoiceId_idx" ON "RefundLog"("invoiceId");

-- CreateIndex
CREATE INDEX "RefundLog_approvedById_idx" ON "RefundLog"("approvedById");

-- CreateIndex
CREATE INDEX "RefundLog_companyId_idx" ON "RefundLog"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundLog_invoiceId_key" ON "RefundLog"("invoiceId");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundLog" ADD CONSTRAINT "RefundLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundLog" ADD CONSTRAINT "RefundLog_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
