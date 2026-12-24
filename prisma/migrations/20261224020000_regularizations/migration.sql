BEGIN;

ALTER TABLE "InstructorPayRate" ADD COLUMN "employment" TEXT NOT NULL DEFAULT 'CLASS_BASED',
  ALTER COLUMN rate DROP NOT NULL, ALTER COLUMN "lateCancellationCompensation" DROP NOT NULL,
  ADD CONSTRAINT "instructor_pay_employment" CHECK (
    ("employment" = 'CLASS_BASED' AND rate IS NOT NULL AND "lateCancellationCompensation" IS NOT NULL) OR
    ("employment" = 'FULL_TIME' AND rate IS NULL AND "lateCancellationCompensation" IS NULL)
  );

ALTER TABLE "Reservation" ADD COLUMN "paymentPending" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "pendingOfferId" UUID REFERENCES "WaitlistEntry"(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION verify_reserved_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."pendingOfferId" IS DISTINCT FROM NEW."pendingOfferId" OR
    (OLD."paymentPending" AND NOT NEW."paymentPending" AND NOT EXISTS (
      SELECT 1 FROM "SingleSessionPurchase" p JOIN "FinancialEntry" e ON e."singleSessionId" = p.id
      WHERE p."reservationId" = NEW.id AND p."voidedAt" IS NULL AND e.kind = 'COLLECTION'
        AND e.amount = p.price AND e.currency = p.currency
    )) THEN
    RAISE EXCEPTION 'A pending reservation requires a full collection' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_payment_state BEFORE UPDATE ON "Reservation"
  FOR EACH ROW EXECUTE FUNCTION verify_reserved_payment();

CREATE TABLE "RegularizationSettlement" (
  "id" UUID PRIMARY KEY,
  "refundId" UUID REFERENCES "RefundObligation"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "adjustmentId" UUID REFERENCES "FinancialAdjustment"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "operatorId" UUID NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "operationKey" UUID NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('COLLECTION', 'REFUND')),
  "amount" DECIMAL NOT NULL CHECK ("amount" > 0 AND "amount" < 'Infinity' AND "amount" = trunc("amount", 2)),
  "remaining" DECIMAL NOT NULL CHECK ("remaining" >= 0 AND "remaining" < 'Infinity' AND "remaining" = trunc("remaining", 2)),
  "currency" VARCHAR(3) NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL,
  "reason" TEXT,
  "evidence" TEXT,
  CONSTRAINT "RegularizationSettlement_origin_check" CHECK (num_nonnulls("refundId","adjustmentId") = 1),
  UNIQUE ("operatorId", "operationKey")
);
CREATE INDEX "RegularizationSettlement_refundId_occurredAt_idx" ON "RegularizationSettlement"("refundId","occurredAt");
CREATE INDEX "RegularizationSettlement_adjustmentId_occurredAt_idx"
  ON "RegularizationSettlement"("adjustmentId","occurredAt");

CREATE FUNCTION check_regularization_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total DECIMAL; paid DECIMAL; prior UUID; currency_code VARCHAR(3); expected_kind TEXT; approved TIMESTAMPTZ;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'A recorded regularization settlement is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."refundId" IS NOT NULL THEN
    SELECT amount, currency, "settlementId", "confirmedAt" INTO total, currency_code, prior, approved
      FROM "RefundObligation" WHERE id = NEW."refundId" FOR UPDATE;
    expected_kind := 'REFUND';
    SELECT coalesce(sum(amount),0) INTO paid FROM "RegularizationSettlement" WHERE "refundId" = NEW."refundId";
  ELSE
    SELECT abs(amount), currency, "settlementId", CASE WHEN amount > 0 THEN 'COLLECTION' ELSE 'REFUND' END,
      CASE WHEN snapshot->>'action' = 'REPORT' THEN "recordedAt"
        ELSE (snapshot #>> '{approval,approvedAt}')::timestamptz END
      INTO total, currency_code, prior, expected_kind, approved
      FROM "FinancialAdjustment" WHERE id = NEW."adjustmentId"
        AND snapshot->>'action' IN ('RETROACTIVE','REPORT') FOR UPDATE;
    SELECT coalesce(sum(amount),0) INTO paid FROM "RegularizationSettlement" WHERE "adjustmentId" = NEW."adjustmentId";
  END IF;
  IF total IS NULL OR approved IS NULL OR prior IS NOT NULL OR NEW.amount > total - paid
    OR NEW.remaining <> total - paid - NEW.amount OR NEW.currency <> currency_code OR NEW.kind <> expected_kind
    OR NEW."occurredAt" < approved OR NEW."occurredAt" > NEW."recordedAt" THEN
    RAISE EXCEPTION 'Invalid regularization settlement' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regularization_integrity BEFORE INSERT OR UPDATE OR DELETE ON "RegularizationSettlement"
  FOR EACH ROW EXECUTE FUNCTION check_regularization_settlement();

CREATE FUNCTION prevent_mixed_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."settlementId" IS DISTINCT FROM OLD."settlementId" AND NEW."settlementId" IS NOT NULL
    AND EXISTS (SELECT 1 FROM "RegularizationSettlement"
      WHERE CASE WHEN TG_TABLE_NAME = 'RefundObligation' THEN "refundId" ELSE "adjustmentId" END = NEW.id) THEN
    RAISE EXCEPTION 'Use the regularization settlement register for the remainder' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_settlement_origin BEFORE UPDATE ON "RefundObligation"
  FOR EACH ROW EXECUTE FUNCTION prevent_mixed_settlement();
CREATE TRIGGER adjustment_settlement_origin BEFORE UPDATE ON "FinancialAdjustment"
  FOR EACH ROW EXECUTE FUNCTION prevent_mixed_settlement();

COMMIT;
