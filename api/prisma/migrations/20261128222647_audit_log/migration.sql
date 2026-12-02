-- CMSR-29 append-only audit trail for every write, login and settings change
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip" TEXT,
    "at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- Index for fast lookup by entity + entityId
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog" ("entity", "entityId");

-- Index for fast lookup by userId + at (timeline queries)
CREATE INDEX "AuditLog_userId_at_idx" ON "AuditLog" ("userId", "at");

-- Comment: append-only table — app DB role has INSERT/SELECT only.
-- No UPDATE/DELETE triggers are defined here; the application enforces this via role permissions.
COMMENT ON TABLE "AuditLog" IS 'Append-only audit trail for every write, login and settings change. App DB role has INSERT/SELECT only.';