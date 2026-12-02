-- CMSR-26: RRA item classifications with a trigram index for the picker search.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE "ItemClass" (
    "code" VARCHAR(10) NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "taxTyCd" VARCHAR(5),
    "majorTarget" BOOLEAN,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ItemClass_pkey" PRIMARY KEY ("code")
);

CREATE INDEX "ItemClass_level_idx" ON "ItemClass"("level");

-- Text search: similarity order with the % operator (not managed by Prisma).
CREATE INDEX "ItemClass_name_trgm_idx" ON "ItemClass" USING GIN ("name" gin_trgm_ops);
-- Digit search: code prefix match (LIKE '123%') needs text_pattern_ops under a non-C collation.
CREATE INDEX "ItemClass_code_pattern_idx" ON "ItemClass" ("code" varchar_pattern_ops);
