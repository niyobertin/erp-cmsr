-- A company may be registered before it has a TIN; fiscal features then wait for one.
ALTER TABLE "Company" ALTER COLUMN "tin" DROP NOT NULL;
