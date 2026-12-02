-- CMSR-31: ordered VSDC outbox.
CREATE TABLE "Outbox" (
    "id" BIGSERIAL NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "endpoint" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "dependsOn" BIGINT,
    "status" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastResultCd" VARCHAR(3),
    "nextTryAt" TIMESTAMPTZ(6),
    "sourceType" VARCHAR(50) NOT NULL,
    "sourceId" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Outbox_status_check" CHECK ("status" IN ('PENDING', 'SENT', 'FAILED', 'DEAD'))
);

CREATE INDEX "Outbox_deviceId_status_id_idx" ON "Outbox"("deviceId", "status", "id");
CREATE INDEX "Outbox_companyId_status_idx" ON "Outbox"("companyId", "status");
CREATE INDEX "Outbox_sourceType_sourceId_idx" ON "Outbox"("sourceType", "sourceId");
