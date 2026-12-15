-- CMSR-73: closed months. A row exists only for a month that was closed; closing is final.
CREATE TYPE "FiscalPeriodStatus" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "FiscalPeriod" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "FiscalPeriodStatus" NOT NULL DEFAULT 'CLOSED',
    "closedAt" TIMESTAMPTZ(6),
    "closedById" UUID,
    CONSTRAINT "FiscalPeriod_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FiscalPeriod_month_range" CHECK ("month" BETWEEN 1 AND 12)
);
CREATE UNIQUE INDEX "FiscalPeriod_companyId_year_month_key" ON "FiscalPeriod"("companyId", "year", "month");

CREATE FUNCTION "fiscal_period_final"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A closed period never reopens' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "FiscalPeriod_final" BEFORE UPDATE OR DELETE ON "FiscalPeriod"
  FOR EACH ROW EXECUTE FUNCTION "fiscal_period_final"();

-- No journal entry is dated inside a closed month (Kigali calendar). The application moves automatic postings to the
-- current open month (and says so in the memo); a manual entry in a closed month is refused with PERIOD_CLOSED.
CREATE FUNCTION "journal_entry_period_open"() RETURNS trigger AS $$
DECLARE
  local_date timestamp := NEW."date" AT TIME ZONE 'Africa/Kigali';
BEGIN
  IF EXISTS (
    SELECT 1 FROM "FiscalPeriod"
    WHERE "companyId" = NEW."companyId" AND "status" = 'CLOSED'
      AND "year" = EXTRACT(YEAR FROM local_date)::int AND "month" = EXTRACT(MONTH FROM local_date)::int
  ) THEN
    RAISE EXCEPTION 'PERIOD_CLOSED: the month of this journal entry is closed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "JournalEntry_period_open" BEFORE INSERT ON "JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION "journal_entry_period_open"();
