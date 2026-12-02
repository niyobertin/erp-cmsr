-- CMSR-60: VSDC signature of every signed document (insert-only) and receipt counters per device/label.
CREATE TABLE "InvoiceSignature" (
    "invoiceId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "label" CHAR(2) NOT NULL,
    "rcptNo" INTEGER NOT NULL,
    "totRcptNo" INTEGER NOT NULL,
    "internalData" VARCHAR(64),
    "receiptSign" VARCHAR(64),
    "vsdcIssuedAt" TIMESTAMPTZ(6) NOT NULL,
    "sdcId" VARCHAR(20) NOT NULL,
    "mrcNo" VARCHAR(20) NOT NULL,
    "qrPayload" TEXT,
    "rawResponse" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceSignature_pkey" PRIMARY KEY ("invoiceId"),
    CONSTRAINT "InvoiceSignature_label_check" CHECK ("label" IN ('NS','NR','CS','CR','TS','TR','PS')),
    CONSTRAINT "InvoiceSignature_counters_positive" CHECK ("rcptNo" >= 1 AND "totRcptNo" >= 1)
);
CREATE INDEX "InvoiceSignature_deviceId_label_rcptNo_idx" ON "InvoiceSignature"("deviceId", "label", "rcptNo");
ALTER TABLE "InvoiceSignature" ADD CONSTRAINT "InvoiceSignature_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Signature rows are insert-only (RRA #50): copies must reprint exactly what the VSDC signed.
CREATE FUNCTION "invoice_signature_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'InvoiceSignature rows are insert-only and cannot be modified (%)', TG_OP;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "InvoiceSignature_immutable" BEFORE UPDATE OR DELETE ON "InvoiceSignature"
  FOR EACH ROW EXECUTE FUNCTION "invoice_signature_immutable"();

-- Where the deployment uses a restricted application role, it also loses UPDATE / DELETE rights.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    EXECUTE 'REVOKE UPDATE, DELETE ON "InvoiceSignature" FROM app_role';
  END IF;
END $$;

CREATE TABLE "ReceiptCounter" (
    "deviceId" UUID NOT NULL,
    "label" CHAR(2) NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,
    "mismatchAt" TIMESTAMPTZ(6),
    "mismatchNote" VARCHAR(200),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReceiptCounter_pkey" PRIMARY KEY ("deviceId", "label"),
    CONSTRAINT "ReceiptCounter_label_check" CHECK ("label" IN ('NS','NR','CS','CR','TS','TR','PS')),
    CONSTRAINT "ReceiptCounter_lastNo_positive" CHECK ("lastNo" >= 0)
);
ALTER TABLE "ReceiptCounter" ADD CONSTRAINT "ReceiptCounter_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
