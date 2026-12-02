-- CMSR-56: approved tax documents can never be changed or deleted (RRA #28, Test T14).
-- Corrections only through new documents (NR refund, CS/CR copy).

-- Header: the issue's trigger, made stricter. Once APPROVED, the only change allowed is
-- APPROVED -> REFUNDED with its refund date / reason (set by the refund flow, step 36).
CREATE OR REPLACE FUNCTION block_approved_invoice_update() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'REFUNDED') THEN
    IF NEW.status NOT IN ('APPROVED', 'REFUNDED')
       OR (OLD.status = 'REFUNDED' AND NEW.status <> 'REFUNDED')
       OR NEW."totAmt" <> OLD."totAmt"
       OR NEW."invcNo" <> OLD."invcNo"
       OR (to_jsonb(NEW) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt'])
          <> (to_jsonb(OLD) - ARRAY['status', 'refundedAt', 'refundReasonCd', 'updatedAt']) THEN
      RAISE EXCEPTION 'Approved invoice % cannot be modified', OLD.id;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_block_approved_invoice BEFORE UPDATE ON "SalesInvoice"
FOR EACH ROW EXECUTE FUNCTION block_approved_invoice_update();

CREATE OR REPLACE FUNCTION block_approved_invoice_delete() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'REFUNDED') THEN
    RAISE EXCEPTION 'Approved invoice % cannot be modified (delete)', OLD.id;
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_block_approved_invoice_delete BEFORE DELETE ON "SalesInvoice"
FOR EACH ROW EXECUTE FUNCTION block_approved_invoice_delete();

-- Lines of an approved invoice: only refundedQty may change (step 36 counts refunded quantities).
CREATE OR REPLACE FUNCTION block_approved_invoice_line_change() RETURNS trigger AS $$
DECLARE
  parent_status "InvoiceStatus";
BEGIN
  SELECT status INTO parent_status FROM "SalesInvoice" WHERE id = OLD."invoiceId";
  IF parent_status IN ('APPROVED', 'REFUNDED') THEN
    IF TG_OP = 'DELETE'
       OR (to_jsonb(NEW) - 'refundedQty') <> (to_jsonb(OLD) - 'refundedQty') THEN
      RAISE EXCEPTION 'Line of approved invoice % cannot be modified', OLD."invoiceId";
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_block_approved_invoice_line BEFORE UPDATE OR DELETE ON "SalesInvoiceLine"
FOR EACH ROW EXECUTE FUNCTION block_approved_invoice_line_change();

-- Payments of an approved invoice are part of the signed document.
CREATE OR REPLACE FUNCTION block_approved_invoice_payment_change() RETURNS trigger AS $$
DECLARE
  parent_status "InvoiceStatus";
BEGIN
  SELECT status INTO parent_status FROM "SalesInvoice" WHERE id = OLD."invoiceId";
  IF parent_status IN ('APPROVED', 'REFUNDED') THEN
    RAISE EXCEPTION 'Payment of approved invoice % cannot be modified', OLD."invoiceId";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_block_approved_invoice_payment BEFORE UPDATE OR DELETE ON "InvoicePayment"
FOR EACH ROW EXECUTE FUNCTION block_approved_invoice_payment_change();

-- DB role layer (where a restricted application role is deployed).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    EXECUTE 'REVOKE DELETE ON "SalesInvoice", "SalesInvoiceLine", "InvoicePayment", "InvoiceSignature", "ElectronicJournal", "AuditLog" FROM app_role';
  END IF;
END $$;
