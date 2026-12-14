-- CMSR-70: customer receipts and supplier payments, allocated to credit invoices / credit purchases.
CREATE TYPE "PartyType" AS ENUM ('CUSTOMER', 'SUPPLIER');

ALTER TABLE "Purchase" ADD COLUMN "openBalance" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_openBalance_nonnegative" CHECK ("openBalance" >= 0);

CREATE TABLE "BankAccount" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "bankName" VARCHAR(80) NOT NULL,
    "accountId" VARCHAR(40) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BankAccount_companyId_name_key" ON "BankAccount"("companyId", "name");

CREATE TABLE "PartyPayment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "paymentNo" INTEGER NOT NULL,
    "partyType" "PartyType" NOT NULL,
    "partyId" UUID NOT NULL,
    "methodCd" VARCHAR(2) NOT NULL,
    "bankAccountId" UUID,
    "amount" DECIMAL(18,2) NOT NULL,
    "allocations" JSONB NOT NULL,
    "unallocated" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidAt" TIMESTAMPTZ(6) NOT NULL,
    "reference" VARCHAR(50),
    "createdById" UUID NOT NULL,
    "idempotencyKey" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartyPayment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartyPayment_idempotencyKey_key" ON "PartyPayment"("idempotencyKey");
CREATE UNIQUE INDEX "PartyPayment_branchId_paymentNo_key" ON "PartyPayment"("branchId", "paymentNo");
CREATE INDEX "PartyPayment_companyId_partyType_partyId_paidAt_idx" ON "PartyPayment"("companyId", "partyType", "partyId", "paidAt");
ALTER TABLE "PartyPayment" ADD CONSTRAINT "PartyPayment_amount_positive" CHECK ("amount" > 0 AND "unallocated" >= 0 AND "unallocated" <= "amount");

CREATE TABLE "PartyCredit" (
    "companyId" UUID NOT NULL,
    "partyType" "PartyType" NOT NULL,
    "partyId" UUID NOT NULL,
    "balance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartyCredit_pkey" PRIMARY KEY ("companyId", "partyType", "partyId")
);
ALTER TABLE "PartyCredit" ADD CONSTRAINT "PartyCredit_balance_nonnegative" CHECK ("balance" >= 0);

CREATE TABLE "PartyPaymentSequence" (
    "branchId" UUID NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PartyPaymentSequence_pkey" PRIMARY KEY ("branchId")
);

-- Payments are history: never edited or deleted (a mistake is corrected by a new, opposite entry in a later step).
CREATE OR REPLACE FUNCTION party_payment_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Payments cannot be edited or deleted';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "PartyPayment_immutable" BEFORE UPDATE OR DELETE ON "PartyPayment"
  FOR EACH ROW EXECUTE FUNCTION party_payment_immutable();
