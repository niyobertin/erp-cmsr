-- CMSR-61: ESC/POS receipt printing and PDF output.
-- Printers are branch data; raw network printers receive the journaled receipt text as ESC/POS bytes.
-- The invoice records the first print of the original; after that only CS/CR copies (step 37) print.

CREATE TABLE "Printer" (
  "id"        UUID NOT NULL DEFAULT gen_random_uuid(),
  "companyId" UUID NOT NULL,
  "branchId"  UUID NOT NULL,
  "name"      VARCHAR(60) NOT NULL,
  "host"      VARCHAR(255) NOT NULL,
  "port"      INTEGER NOT NULL DEFAULT 9100,
  "width"     INTEGER NOT NULL DEFAULT 80,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "active"    BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Printer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Printer_port_check" CHECK ("port" BETWEEN 1 AND 65535),
  CONSTRAINT "Printer_width_check" CHECK ("width" IN (58, 80)),
  CONSTRAINT "Printer_name_check" CHECK (length(btrim("name")) > 0)
);

CREATE UNIQUE INDEX "Printer_branchId_name_key" ON "Printer"("branchId", "name");
CREATE INDEX "Printer_companyId_branchId_active_idx" ON "Printer"("companyId", "branchId", "active");
CREATE INDEX "Printer_branchId_idx" ON "Printer"("branchId");

-- At most one active default printer per branch; the service moves the default atomically.
CREATE UNIQUE INDEX "Printer_one_active_default_per_branch" ON "Printer"("branchId")
WHERE "isDefault" AND "active";

ALTER TABLE "Printer" ADD CONSTRAINT "Printer_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- First-print tracking. printedAt is the first successful print of the original receipt; a reprint is a
-- CS/CR copy (step 37). printClaimedAt is a short lease (60 s) held while bytes go to a network printer.
ALTER TABLE "SalesInvoice"
  ADD COLUMN "printedAt" TIMESTAMPTZ(6),
  ADD COLUMN "printedById" UUID,
  ADD COLUMN "printedOnPrinterId" UUID,
  ADD COLUMN "printClaimedAt" TIMESTAMPTZ(6);

CREATE INDEX "SalesInvoice_printedOnPrinterId_idx" ON "SalesInvoice"("printedOnPrinterId");

ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_printedById_fkey"
  FOREIGN KEY ("printedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_printedOnPrinterId_fkey"
  FOREIGN KEY ("printedOnPrinterId") REFERENCES "Printer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The lock of CMSR-56 stays in force. Printing metadata is not fiscal content, so it may be written on
-- an APPROVED invoice; every fiscal field remains immutable.
CREATE OR REPLACE FUNCTION block_approved_invoice_update() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'REFUNDED') THEN
    IF NEW.status NOT IN ('APPROVED', 'REFUNDED')
       OR (OLD.status = 'REFUNDED' AND NEW.status <> 'REFUNDED')
       OR NEW."totAmt" <> OLD."totAmt"
       OR NEW."invcNo" <> OLD."invcNo"
       OR (to_jsonb(NEW) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt',
                                 'printedAt', 'printedById', 'printedOnPrinterId', 'printClaimedAt'])
          <> (to_jsonb(OLD) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt',
                                    'printedAt', 'printedById', 'printedOnPrinterId', 'printClaimedAt']) THEN
      RAISE EXCEPTION 'Approved invoice % cannot be modified', OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
