-- CMSR-48: weighted-average cost on every ledger line.
ALTER TABLE "StockMovementLine"
  ADD COLUMN "unitCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "avgCostAfter" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- Lines posted before this step carry no cost. Use the item's cost price so valuation and margin have a
-- starting point; the ledger stays append-only, so its trigger is paused for this one backfill only.
ALTER TABLE "StockMovementLine" DISABLE TRIGGER "StockMovementLine_immutable";
UPDATE "StockMovementLine" l
SET "unitCost" = i."costPrice", "avgCostAfter" = i."costPrice"
FROM "Item" i
WHERE i."id" = l."itemId";
ALTER TABLE "StockMovementLine" ENABLE TRIGGER "StockMovementLine_immutable";

-- Balances held before this step start from the item's cost price.
UPDATE "StockBalance" b
SET "avgCost" = i."costPrice"
FROM "Item" i
WHERE i."id" = b."itemId" AND b."avgCost" = 0 AND b."qty" > 0;
