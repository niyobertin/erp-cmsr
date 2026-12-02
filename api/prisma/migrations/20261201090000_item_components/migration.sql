-- CMSR-37: bill of materials. qty of the component consumed per 1 unit of the parent item.
CREATE TABLE "ItemComponent" (
    "parentItemId" UUID NOT NULL,
    "componentItemId" UUID NOT NULL,
    "qty" DECIMAL(13,3) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ItemComponent_pkey" PRIMARY KEY ("parentItemId", "componentItemId"),
    CONSTRAINT "ItemComponent_qty_positive" CHECK ("qty" > 0),
    CONSTRAINT "ItemComponent_not_self" CHECK ("parentItemId" <> "componentItemId")
);

CREATE INDEX "ItemComponent_componentItemId_idx" ON "ItemComponent"("componentItemId");

ALTER TABLE "ItemComponent" ADD CONSTRAINT "ItemComponent_parentItemId_fkey" FOREIGN KEY ("parentItemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ItemComponent" ADD CONSTRAINT "ItemComponent_componentItemId_fkey" FOREIGN KEY ("componentItemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
