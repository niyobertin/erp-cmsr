CREATE TYPE "ProformaStatus" AS ENUM ('OPEN', 'CONVERTED', 'EXPIRED');

CREATE TABLE "ProformaMeta" (
    "invoiceId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "validUntil" DATE NOT NULL,
    "status" "ProformaStatus" NOT NULL DEFAULT 'OPEN',
    "convertedInvoiceId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProformaMeta_pkey" PRIMARY KEY ("invoiceId")
);

CREATE UNIQUE INDEX "ProformaMeta_convertedInvoiceId_key"
ON "ProformaMeta"("convertedInvoiceId");

CREATE INDEX "ProformaMeta_companyId_branchId_status_validUntil_idx"
ON "ProformaMeta"("companyId", "branchId", "status", "validUntil");

ALTER TABLE "ProformaMeta"
ADD CONSTRAINT "ProformaMeta_invoiceId_fkey"
FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProformaMeta"
ADD CONSTRAINT "ProformaMeta_convertedInvoiceId_fkey"
FOREIGN KEY ("convertedInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProformaMeta"
ADD CONSTRAINT "ProformaMeta_companyId_fkey"
FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProformaMeta"
ADD CONSTRAINT "ProformaMeta_branchId_fkey"
FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
