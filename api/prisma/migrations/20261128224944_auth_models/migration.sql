-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CMSR-22 authentication: User and RefreshToken models
CREATE TABLE "User" (
    "id"          UUID          NOT NULL DEFAULT gen_random_uuid(),
    "username"    TEXT          NOT NULL UNIQUE,
    "fullName"    TEXT,
    "passwordHash" TEXT         NOT NULL,
    "posPinHash"  TEXT,
    "roleId"      TEXT,
    "active"      BOOLEAN       NOT NULL DEFAULT true,
    "failedLogins" INT         NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ,
    "lastLoginAt" TIMESTAMPTZ,
    "createdAt"   TIMESTAMPTZ NOT NULL DEFAULT now(),
    "updatedAt"   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE "User" ADD PRIMARY KEY ("id");
CREATE INDEX "User_username_idx" ON "User" ("username");
CREATE INDEX "User_active_idx" ON "User" ("active");
CREATE INDEX "User_lockedUntil_idx" ON "User" ("lockedUntil");

CREATE TABLE "RefreshToken" (
    "id"           UUID           NOT NULL DEFAULT gen_random_uuid(),
    "userId"       UUID           NOT NULL,
    "tokenHash"    TEXT           NOT NULL,
    "familyId"     UUID           NOT NULL,
    "expiresAt"    TIMESTAMPTZ    NOT NULL,
    "revokedAt"    TIMESTAMPTZ,
    "replacedById" UUID,
    "ip"           TEXT,
    "userAgent"    TEXT,
    "createdAt"    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

ALTER TABLE "RefreshToken" ADD PRIMARY KEY ("id");
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken" ("familyId");
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken" ("userId");
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken" ("expiresAt");
