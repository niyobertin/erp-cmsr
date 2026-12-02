-- CMSR-35: item push to RRA (/items/saveItems via the outbox) and restore (/items/selectItems).
-- Last VSDC error of an item whose message went DEAD (syncStatus FAILED); cleared on the next send.
ALTER TABLE "Item" ADD COLUMN "syncError" VARCHAR(500);
