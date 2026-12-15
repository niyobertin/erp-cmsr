-- CMSR-72: expenses and bank reconciliation.
ALTER TYPE "JournalSource" ADD VALUE 'EXPENSE';
CREATE TYPE "ReconciliationStatus" AS ENUM ('OPEN', 'CLOSED');

ALTER TABLE "Expense"
    ADD COLUMN "accountId" UUID,
    ADD COLUMN "methodCd" VARCHAR(2) NOT NULL DEFAULT '01',
    ADD COLUMN "bankAccountId" UUID,
    ADD COLUMN "payee" VARCHAR(120),
    ADD COLUMN "createdById" UUID,
    ADD COLUMN "attachmentName" VARCHAR(200),
    ADD COLUMN "attachmentMime" VARCHAR(60),
    ADD COLUMN "attachmentSize" INTEGER,
    ADD COLUMN "attachmentSha256" CHAR(64),
    ADD CONSTRAINT "Expense_not_credit" CHECK ("methodCd" <> '02');
CREATE INDEX "Expense_accountId_idx" ON "Expense"("accountId");

CREATE TABLE "BankReconciliation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "bankAccountId" UUID NOT NULL,
    "statementDate" DATE NOT NULL,
    "statementBalance" DECIMAL(18,2) NOT NULL,
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'OPEN',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,
    "closedAt" TIMESTAMPTZ(6),
    CONSTRAINT "BankReconciliation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BankReconciliation_companyId_bankAccountId_statementDate_idx" ON "BankReconciliation"("companyId", "bankAccountId", "statementDate");

CREATE TABLE "BankStatementLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reconciliationId" UUID NOT NULL,
    "lineDate" DATE NOT NULL,
    "ref" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "journalLineId" UUID,
    CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BankStatementLine_journalLineId_key" ON "BankStatementLine"("journalLineId");
CREATE INDEX "BankStatementLine_reconciliationId_idx" ON "BankStatementLine"("reconciliationId");
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "BankReconciliation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A closed reconciliation is a record: its header and its statement lines never change.
CREATE FUNCTION "bank_reconciliation_closed_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Bank reconciliations are kept' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'A closed bank reconciliation cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "BankReconciliation_closed_guard" BEFORE UPDATE OR DELETE ON "BankReconciliation"
  FOR EACH ROW EXECUTE FUNCTION "bank_reconciliation_closed_guard"();

CREATE FUNCTION "bank_statement_line_closed_guard"() RETURNS trigger AS $$
DECLARE
  parent uuid := COALESCE(NEW."reconciliationId", OLD."reconciliationId");
BEGIN
  IF EXISTS (SELECT 1 FROM "BankReconciliation" WHERE "id" = parent AND "status" = 'CLOSED') THEN
    RAISE EXCEPTION 'A closed bank reconciliation cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "BankStatementLine_closed_guard" BEFORE INSERT OR UPDATE OR DELETE ON "BankStatementLine"
  FOR EACH ROW EXECUTE FUNCTION "bank_statement_line_closed_guard"();
