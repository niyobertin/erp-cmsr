-- Company receipt address: only addressLine1 is required; lines 2 and 3 become optional.
ALTER TABLE "Company" ALTER COLUMN "addressLine2" DROP NOT NULL,
ALTER COLUMN "addressLine3" DROP NOT NULL;
