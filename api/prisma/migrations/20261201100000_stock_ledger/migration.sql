-- CMSR-43: stock ledger. StockLedgerService.post(tx, input) is the only writer of these tables.

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockBalance" (
    "itemId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "qty" DECIMAL(13,3) NOT NULL DEFAULT 0,
    "avgCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("itemId","warehouseId")
);

-- CreateTable
CREATE TABLE "StockSequence" (
    "branchId" UUID NOT NULL,
    "lastSarNo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StockSequence_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "sarNo" INTEGER NOT NULL,
    "orgSarNo" INTEGER NOT NULL,
    "sarTyCd" VARCHAR(2) NOT NULL,
    "registrationType" CHAR(1) NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL,
    "sourceType" VARCHAR(20) NOT NULL,
    "sourceId" VARCHAR(100),
    "custTin" VARCHAR(9),
    "custNm" VARCHAR(60),
    "custBhfId" VARCHAR(2),
    "totTaxblAmt" DECIMAL(18,2) NOT NULL,
    "totTaxAmt" DECIMAL(18,2) NOT NULL,
    "totAmt" DECIMAL(18,2) NOT NULL,
    "remark" VARCHAR(400),
    "syncStatus" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "syncError" VARCHAR(500),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovementLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "movementId" UUID NOT NULL,
    "itemSeq" INTEGER NOT NULL,
    "itemId" UUID NOT NULL,
    "qty" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "taxTyCd" CHAR(1) NOT NULL,
    "taxableAmt" DECIMAL(18,2) NOT NULL,
    "taxAmt" DECIMAL(18,2) NOT NULL,
    "totalAmt" DECIMAL(18,2) NOT NULL,
    "batchId" VARCHAR(100),
    "expiryDate" DATE,
    "balanceAfter" DECIMAL(13,3) NOT NULL,

    CONSTRAINT "StockMovementLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Warehouse_companyId_idx" ON "Warehouse"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_branchId_name_key" ON "Warehouse"("branchId", "name");

-- CreateIndex
CREATE INDEX "StockBalance_warehouseId_idx" ON "StockBalance"("warehouseId");

-- CreateIndex
CREATE INDEX "StockMovement_companyId_branchId_occurredAt_idx" ON "StockMovement"("companyId", "branchId", "occurredAt");

-- CreateIndex
CREATE INDEX "StockMovement_sourceType_sourceId_idx" ON "StockMovement"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_branchId_sarNo_key" ON "StockMovement"("branchId", "sarNo");

-- CreateIndex
CREATE INDEX "StockMovementLine_itemId_idx" ON "StockMovementLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovementLine_movementId_itemSeq_key" ON "StockMovementLine"("movementId", "itemSeq");

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovementLine" ADD CONSTRAINT "StockMovementLine_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovementLine" ADD CONSTRAINT "StockMovementLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Quantities in the ledger are positive; the direction comes from sarTyCd (class 12).
ALTER TABLE "StockMovementLine" ADD CONSTRAINT "StockMovementLine_qty_positive" CHECK ("qty" > 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_registrationType_check" CHECK ("registrationType" IN ('A', 'M'));
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_sarNo_positive" CHECK ("sarNo" > 0 AND "orgSarNo" > 0);

-- One default warehouse per branch.
CREATE UNIQUE INDEX "Warehouse_one_default_per_branch" ON "Warehouse"("branchId") WHERE "isDefault";

-- Every existing branch gets its default warehouse.
INSERT INTO "Warehouse" ("companyId", "branchId", "name", "isDefault")
SELECT b."companyId", b."id", 'Main warehouse', true FROM "Branch" b
ON CONFLICT DO NOTHING;

-- The ledger is append-only (fiscal data is never deleted, AGENTS §5.14). Lines never change; a movement
-- only changes its RRA sync status. Corrections are new movements.
CREATE FUNCTION "stock_ledger_line_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Stock ledger lines are append-only; post a correcting movement instead' USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "StockMovementLine_immutable" BEFORE UPDATE OR DELETE ON "StockMovementLine"
  FOR EACH ROW EXECUTE FUNCTION "stock_ledger_line_immutable"();

CREATE FUNCTION "stock_movement_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Stock movements cannot be deleted; post a correcting movement instead' USING ERRCODE = 'restrict_violation';
  END IF;
  IF ROW(NEW."companyId", NEW."branchId", NEW."warehouseId", NEW."deviceId", NEW."sarNo", NEW."orgSarNo", NEW."sarTyCd",
         NEW."registrationType", NEW."occurredAt", NEW."sourceType", NEW."sourceId", NEW."custTin", NEW."custNm", NEW."custBhfId",
         NEW."totTaxblAmt", NEW."totTaxAmt", NEW."totAmt", NEW."remark", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."companyId", OLD."branchId", OLD."warehouseId", OLD."deviceId", OLD."sarNo", OLD."orgSarNo", OLD."sarTyCd",
         OLD."registrationType", OLD."occurredAt", OLD."sourceType", OLD."sourceId", OLD."custTin", OLD."custNm", OLD."custBhfId",
         OLD."totTaxblAmt", OLD."totTaxAmt", OLD."totAmt", OLD."remark", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Stock movements are append-only; only the RRA sync status may change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "StockMovement_immutable" BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION "stock_movement_immutable"();
