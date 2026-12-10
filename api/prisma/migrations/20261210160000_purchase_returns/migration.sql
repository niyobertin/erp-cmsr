-- CMSR-63: a purchase return points at the purchase it returns.
ALTER TABLE "Purchase" ADD COLUMN "originalPurchaseId" UUID;
CREATE INDEX "Purchase_originalPurchaseId_idx" ON "Purchase"("originalPurchaseId");
