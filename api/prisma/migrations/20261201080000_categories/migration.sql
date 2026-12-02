-- CMSR-36: item category tree (per company) and the Item.categoryId foreign key.
CREATE TABLE "Category" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "parentId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Category_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Category_not_own_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id"),
    CONSTRAINT "Category_name_not_blank" CHECK (length(btrim("name")) > 0)
);

CREATE INDEX "Category_companyId_parentId_idx" ON "Category"("companyId", "parentId");
-- Sibling names are unique per company, ignoring case (top-level rows share the zero uuid).
CREATE UNIQUE INDEX "Category_sibling_name_key" ON "Category"(
  "companyId", COALESCE("parentId", '00000000-0000-0000-0000-000000000000'::uuid), lower("name")
);

ALTER TABLE "Category" ADD CONSTRAINT "Category_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Categories are deactivated, never deleted (items and reports keep pointing at them).
CREATE FUNCTION "category_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Categories cannot be deleted; deactivate them instead' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Category_no_delete" BEFORE DELETE ON "Category"
  FOR EACH ROW EXECUTE FUNCTION "category_no_delete"();

-- Item.categoryId existed without a table (CMSR-34); clear any value that points nowhere, then add the FK.
UPDATE "Item" SET "categoryId" = NULL WHERE "categoryId" IS NOT NULL;
ALTER TABLE "Item" ADD CONSTRAINT "Item_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
