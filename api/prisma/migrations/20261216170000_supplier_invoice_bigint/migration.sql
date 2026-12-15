-- Supplier invoice numbers from RRA have ten digits (e.g. 2440932811) and do not fit INTEGER.
ALTER TABLE "Purchase" ALTER COLUMN "spplrInvcNo" TYPE BIGINT;
ALTER TABLE "RraIncomingPurchase" ALTER COLUMN "spplrInvcNo" TYPE BIGINT;
