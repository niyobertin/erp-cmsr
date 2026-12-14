-- CMSR-33: 24-hour offline watch (last RRA contact, last warning, sales block).
ALTER TABLE "Device" ADD COLUMN "lastRraContactAt" TIMESTAMPTZ(6);
ALTER TABLE "Device" ADD COLUMN "offlineWarnedAt" TIMESTAMPTZ(6);
ALTER TABLE "Device" ADD COLUMN "salesBlockedReason" VARCHAR(40);
ALTER TABLE "Device" ADD COLUMN "salesBlockedAt" TIMESTAMPTZ(6);
-- Devices that are already running count the migration moment as their last contact.
UPDATE "Device" SET "lastRraContactAt" = COALESCE("lastHealthOkAt", now()) WHERE "initializedAt" IS NOT NULL;
