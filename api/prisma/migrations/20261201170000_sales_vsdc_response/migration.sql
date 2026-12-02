-- CMSR-50: keep the VSDC 000 answer on the invoice as soon as it arrives, so a sale whose second
-- transaction failed can be finished with the same Idempotency-Key instead of being signed again.
ALTER TABLE "SalesInvoice" ADD COLUMN "vsdcResponse" JSONB;
