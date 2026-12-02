-- CMSR-50: normal sale (NS) end to end.

-- The dashboard placeholder table becomes DashboardSale (demo / imported history, not fiscal documents).
ALTER TABLE "SalesInvoice" RENAME TO "DashboardSale";
ALTER TABLE "DashboardSale" RENAME CONSTRAINT "SalesInvoice_pkey" TO "DashboardSale_pkey";
ALTER INDEX "SalesInvoice_branchId_issuedAt_idx" RENAME TO "DashboardSale_branchId_issuedAt_idx";
ALTER INDEX "SalesInvoice_branchId_invoiceNo_key" RENAME TO "DashboardSale_branchId_invoiceNo_key";

CREATE TYPE "SalesType" AS ENUM ('NORMAL', 'COPY', 'TRAINING', 'PROFORMA');
CREATE TYPE "ReceiptType" AS ENUM ('SALE', 'REFUND');
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'PENDING_SIGNATURE', 'APPROVED', 'FAILED', 'CANCELLED', 'REFUNDED');

CREATE TABLE "SalesInvoice" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "invcNo" INTEGER NOT NULL,
    "salesType" "SalesType" NOT NULL,
    "receiptType" "ReceiptType" NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "originalInvoiceId" UUID,
    "customerId" UUID,
    "custTin" CHAR(9),
    "custName" VARCHAR(60),
    "custMobile" VARCHAR(20),
    "purchaseCode" VARCHAR(6),
    "paymentTypeCd" VARCHAR(5),
    "salesDate" DATE NOT NULL,
    "confirmedAt" TIMESTAMPTZ(6),
    "stockReleasedAt" TIMESTAMPTZ(6),
    "refundedAt" TIMESTAMPTZ(6),
    "refundReasonCd" VARCHAR(5),
    "totItemCnt" INTEGER NOT NULL,
    "taxblAmtA" DECIMAL(18,2) NOT NULL,
    "taxblAmtB" DECIMAL(18,2) NOT NULL,
    "taxblAmtC" DECIMAL(18,2) NOT NULL,
    "taxblAmtD" DECIMAL(18,2) NOT NULL,
    "taxRtA" DECIMAL(7,2) NOT NULL,
    "taxRtB" DECIMAL(7,2) NOT NULL,
    "taxRtC" DECIMAL(7,2) NOT NULL,
    "taxRtD" DECIMAL(7,2) NOT NULL,
    "taxAmtA" DECIMAL(18,2) NOT NULL,
    "taxAmtB" DECIMAL(18,2) NOT NULL,
    "taxAmtC" DECIMAL(18,2) NOT NULL,
    "taxAmtD" DECIMAL(18,2) NOT NULL,
    "totTaxblAmt" DECIMAL(18,2) NOT NULL,
    "totTaxAmt" DECIMAL(18,2) NOT NULL,
    "totAmt" DECIMAL(18,2) NOT NULL,
    "totDiscount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "zReportNo" INTEGER,
    "remark" VARCHAR(400),
    "rraResultCd" VARCHAR(3),
    "rraResultMsg" VARCHAR(500),
    "issuedById" UUID NOT NULL,
    "idempotencyKey" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesInvoice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalesInvoice_invcNo_positive" CHECK ("invcNo" >= 1),
    CONSTRAINT "SalesInvoice_custTin_format" CHECK ("custTin" IS NULL OR "custTin" ~ '^[0-9]{9}$'),
    CONSTRAINT "SalesInvoice_purchaseCode_needs_tin" CHECK ("purchaseCode" IS NULL OR "custTin" IS NOT NULL)
);
CREATE UNIQUE INDEX "SalesInvoice_idempotencyKey_key" ON "SalesInvoice"("idempotencyKey");
CREATE UNIQUE INDEX "SalesInvoice_branchId_invcNo_key" ON "SalesInvoice"("branchId", "invcNo");
CREATE INDEX "SalesInvoice_companyId_branchId_createdAt_idx" ON "SalesInvoice"("companyId", "branchId", "createdAt");
CREATE INDEX "SalesInvoice_branchId_status_salesDate_idx" ON "SalesInvoice"("branchId", "status", "salesDate");
CREATE INDEX "SalesInvoice_customerId_idx" ON "SalesInvoice"("customerId");
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SalesInvoiceLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoiceId" UUID NOT NULL,
    "itemSeq" INTEGER NOT NULL,
    "itemId" UUID NOT NULL,
    "itemCd" VARCHAR(20) NOT NULL,
    "itemClsCd" VARCHAR(10) NOT NULL,
    "itemName" VARCHAR(200) NOT NULL,
    "barcode" VARCHAR(20),
    "pkgUnitCd" VARCHAR(5) NOT NULL,
    "pkg" DECIMAL(13,2) NOT NULL,
    "qtyUnitCd" VARCHAR(5) NOT NULL,
    "qty" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "supplyAmt" DECIMAL(18,2) NOT NULL,
    "discountRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discountAmt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxTyCd" CHAR(1) NOT NULL,
    "taxableAmt" DECIMAL(18,2) NOT NULL,
    "taxAmt" DECIMAL(18,2) NOT NULL,
    "totalAmt" DECIMAL(18,2) NOT NULL,
    "costAmt" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "refundedQty" DECIMAL(13,3) NOT NULL DEFAULT 0,
    CONSTRAINT "SalesInvoiceLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalesInvoiceLine_qty_positive" CHECK ("qty" > 0),
    CONSTRAINT "SalesInvoiceLine_refundedQty_range" CHECK ("refundedQty" >= 0 AND "refundedQty" <= "qty")
);
CREATE UNIQUE INDEX "SalesInvoiceLine_invoiceId_itemSeq_key" ON "SalesInvoiceLine"("invoiceId", "itemSeq");
CREATE INDEX "SalesInvoiceLine_itemId_idx" ON "SalesInvoiceLine"("itemId");
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "InvoicePayment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoiceId" UUID NOT NULL,
    "methodCd" VARCHAR(2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" VARCHAR(50),
    CONSTRAINT "InvoicePayment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvoicePayment_amount_positive" CHECK ("amount" > 0)
);
CREATE INDEX "InvoicePayment_invoiceId_idx" ON "InvoicePayment"("invoiceId");
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CMSR-60 left InvoiceSignature.invoiceId as a plain column. NOT VALID: rows written before this
-- migration (none in production; test databases may hold some) are not re-checked; every new row is.
ALTER TABLE "InvoiceSignature" ADD CONSTRAINT "InvoiceSignature_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

CREATE TABLE "IdempotencyKey" (
    "companyId" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "userId" UUID NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("companyId", "key")
);
