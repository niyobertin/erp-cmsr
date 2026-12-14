-- CMSR-76: Z reports (end of day, numbered per device).
CREATE TABLE "ZReport" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "reportNo" INTEGER NOT NULL,
    "periodFrom" TIMESTAMPTZ(6) NOT NULL,
    "periodTo" TIMESTAMPTZ(6) NOT NULL,
    "data" JSONB NOT NULL,
    "printedText" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ZReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ZReport_deviceId_reportNo_key" ON "ZReport"("deviceId", "reportNo");
CREATE INDEX "ZReport_branchId_createdAt_idx" ON "ZReport"("branchId", "createdAt");

CREATE OR REPLACE FUNCTION z_report_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Z reports cannot be changed or deleted';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ZReport_immutable" BEFORE UPDATE OR DELETE ON "ZReport"
  FOR EACH ROW EXECUTE FUNCTION z_report_immutable();
