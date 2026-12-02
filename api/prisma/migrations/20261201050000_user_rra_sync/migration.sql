-- CMSR-24: user management and backup of users to RRA (/branches/saveBrancheUsers).
ALTER TABLE "User" ADD COLUMN "phone" VARCHAR(20);
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "syncedToRraAt" TIMESTAMPTZ(6);
