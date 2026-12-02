-- CMSR-44: stock adjustments, discarding. The stock change is the linked StockMovement (CMSR-43).
CREATE TABLE "StockAdjustment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "sarTyCd" VARCHAR(2) NOT NULL,
    "reason" VARCHAR(400) NOT NULL,
    "movementId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockAdjustment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StockAdjustment_reason_length" CHECK (char_length(btrim("reason")) >= 5)
);

CREATE UNIQUE INDEX "StockAdjustment_movementId_key" ON "StockAdjustment"("movementId");
CREATE INDEX "StockAdjustment_companyId_branchId_createdAt_idx" ON "StockAdjustment"("companyId", "branchId", "createdAt");

ALTER TABLE "StockAdjustment" ADD CONSTRAINT "StockAdjustment_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Adjustments are fiscal records: never changed or deleted.
CREATE FUNCTION "stock_adjustment_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Stock adjustments are append-only' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "StockAdjustment_immutable" BEFORE UPDATE OR DELETE ON "StockAdjustment"
  FOR EACH ROW EXECUTE FUNCTION "stock_adjustment_immutable"();
