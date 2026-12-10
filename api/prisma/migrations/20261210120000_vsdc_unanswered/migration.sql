-- A receipt whose saveSales got no answer (timeout / connection lost). The VSDC may or may not have
-- signed it, so it is kept PENDING_SIGNATURE with its exact request and re-sent, never re-numbered.
ALTER TABLE "SalesInvoice" ADD COLUMN "vsdcUnansweredAt" TIMESTAMPTZ(6);
CREATE INDEX "SalesInvoice_deviceId_vsdcUnansweredAt_idx" ON "SalesInvoice"("deviceId", "vsdcUnansweredAt") WHERE "vsdcUnansweredAt" IS NOT NULL;
