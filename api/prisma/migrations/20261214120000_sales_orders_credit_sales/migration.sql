-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'INVOICED', 'CANCELLED');
-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "openBalance" DECIMAL(18,2) NOT NULL DEFAULT 0;
-- CreateTable
CREATE TABLE "SalesOrder" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "soNo" INTEGER NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" VARCHAR(400),
    "invoiceId" UUID,
    "createdById" UUID NOT NULL,
    "confirmedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesOrder_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "SalesOrderLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "orderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" UUID NOT NULL,
    "qty" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "discountRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    CONSTRAINT "SalesOrderLine_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "SalesOrderSequence" (
    "branchId" UUID NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SalesOrderSequence_pkey" PRIMARY KEY ("branchId")
);
-- CreateIndex
CREATE UNIQUE INDEX "SalesOrder_invoiceId_key" ON "SalesOrder"("invoiceId");
-- CreateIndex
CREATE INDEX "SalesOrder_companyId_branchId_status_createdAt_idx" ON "SalesOrder"("companyId", "branchId", "status", "createdAt");
-- CreateIndex
CREATE INDEX "SalesOrder_customerId_idx" ON "SalesOrder"("customerId");
-- CreateIndex
CREATE UNIQUE INDEX "SalesOrder_branchId_soNo_key" ON "SalesOrder"("branchId", "soNo");
-- CreateIndex
CREATE INDEX "SalesOrderLine_itemId_idx" ON "SalesOrderLine"("itemId");
-- CreateIndex
CREATE UNIQUE INDEX "SalesOrderLine_orderId_lineNo_key" ON "SalesOrderLine"("orderId", "lineNo");
-- CreateIndex
CREATE INDEX "SalesInvoice_companyId_openBalance_idx" ON "SalesInvoice"("companyId", "openBalance");
-- AddForeignKey
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SalesOrderLine" ADD CONSTRAINT "SalesOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "SalesOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "SalesOrderLine" ADD CONSTRAINT "SalesOrderLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CMSR-55: a credit receivable can never go negative, and only credit signed sales carry one.
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_openBalance_nonnegative" CHECK ("openBalance" >= 0);

-- The lock of CMSR-56 stays in force. openBalance (what a credit customer still owes) is not fiscal
-- content: customer receipts reduce it after approval (CMSR-70). Every fiscal field remains immutable.
CREATE OR REPLACE FUNCTION block_approved_invoice_update() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'REFUNDED') THEN
    IF NEW.status NOT IN ('APPROVED', 'REFUNDED')
       OR (OLD.status = 'REFUNDED' AND NEW.status <> 'REFUNDED')
       OR NEW."totAmt" <> OLD."totAmt"
       OR NEW."invcNo" <> OLD."invcNo"
       OR (to_jsonb(NEW) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt',
                                 'printedAt', 'printedById', 'printedOnPrinterId', 'printClaimedAt', 'openBalance'])
          <> (to_jsonb(OLD) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt',
                                    'printedAt', 'printedById', 'printedOnPrinterId', 'printClaimedAt', 'openBalance']) THEN
      RAISE EXCEPTION 'Approved invoice % cannot be modified', OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
