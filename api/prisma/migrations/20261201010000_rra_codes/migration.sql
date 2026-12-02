-- CMSR-25: RRA codes (/code/selectCodes) and sync state.
CREATE TABLE "CodeClass" (
    "cls" VARCHAR(5) NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "userDfnNm1" TEXT,
    "userDfnNm2" TEXT,
    "userDfnNm3" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CodeClass_pkey" PRIMARY KEY ("cls")
);

CREATE TABLE "Code" (
    "cls" VARCHAR(5) NOT NULL,
    "cd" VARCHAR(20) NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "userDfnCd1" VARCHAR(20),
    "userDfnCd2" VARCHAR(20),
    "userDfnCd3" VARCHAR(20),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Code_pkey" PRIMARY KEY ("cls","cd")
);

CREATE INDEX "Code_cls_active_sortOrder_idx" ON "Code"("cls", "active", "sortOrder");

ALTER TABLE "Code" ADD CONSTRAINT "Code_cls_fkey" FOREIGN KEY ("cls") REFERENCES "CodeClass"("cls") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SyncState" (
    "kind" VARCHAR(30) NOT NULL,
    "lastReqDt" CHAR(14) NOT NULL,
    "lastSyncAt" TIMESTAMPTZ(6),
    "lastResultCd" VARCHAR(3),
    "lastResultMsg" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("kind")
);
