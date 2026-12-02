-- CMSR-81: hash-chained electronic journal (append-only).
CREATE TABLE "ElectronicJournal" (
    "id" BIGSERIAL NOT NULL,
    "deviceId" UUID NOT NULL,
    "invoiceId" UUID,
    "label" VARCHAR(2) NOT NULL,
    "text" TEXT NOT NULL,
    "prevHash" CHAR(64) NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ElectronicJournal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ElectronicJournal_label_check" CHECK ("label" IN ('NS','NR','CS','CR','TS','TR','PS','X','Z')),
    CONSTRAINT "ElectronicJournal_hash_format" CHECK ("hash" ~ '^[0-9a-f]{64}$' AND "prevHash" ~ '^[0-9a-f]{64}$')
);
CREATE INDEX "ElectronicJournal_deviceId_createdAt_idx" ON "ElectronicJournal"("deviceId", "createdAt");
CREATE INDEX "ElectronicJournal_deviceId_id_idx" ON "ElectronicJournal"("deviceId", "id");
CREATE INDEX "ElectronicJournal_invoiceId_idx" ON "ElectronicJournal"("invoiceId");
ALTER TABLE "ElectronicJournal" ADD CONSTRAINT "ElectronicJournal_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only (AGENTS §5.11): no UPDATE, no DELETE.
CREATE FUNCTION "electronic_journal_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'The electronic journal is append-only and cannot be modified (%)', TG_OP;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ElectronicJournal_immutable" BEFORE UPDATE OR DELETE ON "ElectronicJournal"
  FOR EACH ROW EXECUTE FUNCTION "electronic_journal_immutable"();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    EXECUTE 'REVOKE UPDATE, DELETE ON "ElectronicJournal" FROM app_role';
  END IF;
END $$;
