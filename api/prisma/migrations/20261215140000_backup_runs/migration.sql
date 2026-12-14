-- CMSR-82: evidence of nightly backups and weekly restore tests.
CREATE TYPE "BackupRunKind" AS ENUM ('BACKUP', 'RESTORE_TEST');
CREATE TYPE "BackupRunStatus" AS ENUM ('RUNNING', 'OK', 'FAILED');

CREATE TABLE "BackupRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" "BackupRunKind" NOT NULL,
    "status" "BackupRunStatus" NOT NULL DEFAULT 'RUNNING',
    "trigger" VARCHAR(20) NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "fileName" VARCHAR(200),
    "sizeBytes" BIGINT,
    "sha256" CHAR(64),
    "offsiteStatus" VARCHAR(10),
    "detail" JSONB,
    "error" VARCHAR(500),
    "triggeredById" UUID,
    CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BackupRun_kind_startedAt_idx" ON "BackupRun"("kind", "startedAt");

CREATE OR REPLACE FUNCTION backup_run_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Backup runs cannot be deleted';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "BackupRun_no_delete" BEFORE DELETE ON "BackupRun"
  FOR EACH ROW EXECUTE FUNCTION backup_run_no_delete();
