-- CMSR-27: RRA notices inbox and branch list sync.

-- Per-company sync keys ("notices:<companyId>", "branches:<companyId>") are longer than 30 characters.
ALTER TABLE "SyncState" ALTER COLUMN "kind" TYPE VARCHAR(60);

ALTER TABLE "Branch"
    ADD COLUMN "rraSyncedAt" TIMESTAMPTZ(6),
    ADD COLUMN "rraStatusCode" VARCHAR(2),
    ADD COLUMN "rraMismatch" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Notice" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "noticeNo" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "detailUrl" TEXT,
    "registrarName" TEXT,
    "registeredAt" TIMESTAMPTZ(6) NOT NULL,
    "readAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Notice_companyId_noticeNo_key" ON "Notice"("companyId", "noticeNo");
CREATE INDEX "Notice_companyId_registeredAt_idx" ON "Notice"("companyId", "registeredAt" DESC);
-- Unread badge: count of the company's unread notices.
CREATE INDEX "Notice_companyId_unread_idx" ON "Notice"("companyId") WHERE "readAt" IS NULL;

ALTER TABLE "Notice" ADD CONSTRAINT "Notice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
