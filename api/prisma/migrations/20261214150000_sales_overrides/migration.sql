-- CMSR-40: short-lived, single-use manager override tokens for credit sales above the credit limit.
CREATE TABLE "SalesOverride" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "purpose" VARCHAR(20) NOT NULL DEFAULT 'CREDIT_LIMIT',
    "customerId" UUID,
    "tokenHash" CHAR(64) NOT NULL,
    "managerId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "reason" VARCHAR(400) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "usedInvoiceId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesOverride_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SalesOverride_tokenHash_key" ON "SalesOverride"("tokenHash");
CREATE INDEX "SalesOverride_companyId_expiresAt_idx" ON "SalesOverride"("companyId", "expiresAt");
CREATE INDEX "SalesOverride_usedInvoiceId_idx" ON "SalesOverride"("usedInvoiceId");

-- Override history is append-only apart from consuming a token: rows are never deleted.
CREATE OR REPLACE FUNCTION sales_override_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Sales override records cannot be deleted';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "SalesOverride_no_delete" BEFORE DELETE ON "SalesOverride"
  FOR EACH ROW EXECUTE FUNCTION sales_override_no_delete();
