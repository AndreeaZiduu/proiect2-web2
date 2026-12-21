BEGIN;
CREATE TABLE "RefundObligation" (
    "id" UUID NOT NULL,
    "conversionId" UUID NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3) NOT NULL,
    "dueDate" DATE NOT NULL,
    "settlementId" UUID,

    CONSTRAINT "RefundObligation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinancialAdjustment" (
    "id" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "operatorId" UUID NOT NULL,
    "conversionId" UUID,
    "originalEntryId" UUID,
    "settlementId" UUID,
    "reason" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefundObligation_conversionId_key" ON "RefundObligation"("conversionId");

CREATE UNIQUE INDEX "RefundObligation_settlementId_key" ON "RefundObligation"("settlementId");

CREATE INDEX "RefundObligation_dueDate_idx" ON "RefundObligation"("dueDate");

CREATE UNIQUE INDEX "FinancialAdjustment_settlementId_key" ON "FinancialAdjustment"("settlementId");

CREATE INDEX "FinancialAdjustment_subscriptionId_idx" ON "FinancialAdjustment"("subscriptionId");

CREATE UNIQUE INDEX "FinancialAdjustment_operatorId_operationKey_key" ON "FinancialAdjustment"("operatorId", "operationKey");

ALTER TABLE "RefundObligation" ADD CONSTRAINT "RefundObligation_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "SubscriptionConversion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RefundObligation" ADD CONSTRAINT "RefundObligation_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FinancialEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "SubscriptionConversion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_originalEntryId_fkey" FOREIGN KEY ("originalEntryId") REFERENCES "FinancialEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT "FinancialAdjustment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FinancialEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RefundObligation" ADD CONSTRAINT refund_terms CHECK (
  amount > 0 AND amount < 'Infinity' AND amount = trunc(amount, 2) AND currency ~ '^[A-Z]{3}$'
  AND "dueDate" = ("confirmedAt" AT TIME ZONE 'Europe/Bucharest')::date + 9
);
ALTER TABLE "FinancialAdjustment" ADD CONSTRAINT adjustment_terms CHECK (
  length(trim(reason)) > 0 AND currency ~ '^[A-Z]{3}$' AND jsonb_typeof(snapshot) = 'object'
  AND abs(amount) < 'Infinity' AND amount = trunc(amount, 2)
  AND num_nonnulls("originalEntryId", "conversionId") >= 1
  AND ("settlementId" IS NULL OR "settlementId" IS DISTINCT FROM "originalEntryId")
);

-- A settlement must match the specific obligation, not just any financial entry.
CREATE FUNCTION check_refund_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD."settlementId" IS NOT NULL OR
      (to_jsonb(OLD) - 'settlementId') IS DISTINCT FROM (to_jsonb(NEW) - 'settlementId')) THEN
    RAISE EXCEPTION 'Fixed refund obligation' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "SubscriptionConversion" c WHERE c.id = NEW."conversionId"
    AND c.settlement = -NEW.amount AND c.currency = NEW.currency AND c."confirmedAt" = NEW."confirmedAt") THEN
    RAISE EXCEPTION 'Invalid refund origin' USING ERRCODE = '23514';
  END IF;
  IF NEW."settlementId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "FinancialEntry" e WHERE e.id = NEW."settlementId" AND e.kind = 'REFUND'
      AND e."conversionId" = NEW."conversionId" AND e.amount = NEW.amount AND e.currency = NEW.currency
  ) THEN RAISE EXCEPTION 'Invalid refund settlement' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_links BEFORE INSERT OR UPDATE ON "RefundObligation"
FOR EACH ROW EXECUTE FUNCTION check_refund_links();

CREATE FUNCTION check_entry_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."conversionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" c WHERE c.id = NEW."conversionId"
      AND NEW."subscriptionId" IN (c."sourceId", c."targetId")
      AND c.currency = NEW.currency
      AND c.settlement = CASE WHEN NEW.kind = 'REFUND' THEN -NEW.amount ELSE NEW.amount END
  ) THEN RAISE EXCEPTION 'Invalid movement origin' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER entry_origin BEFORE INSERT ON "FinancialEntry"
FOR EACH ROW EXECUTE FUNCTION check_entry_origin();

CREATE FUNCTION check_adjustment_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."originalEntryId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "FinancialEntry" e WHERE e.id = NEW."originalEntryId"
      AND e."subscriptionId" = NEW."subscriptionId" AND e.currency = NEW.currency
  ) THEN RAISE EXCEPTION 'Invalid original movement' USING ERRCODE = '23514'; END IF;
  IF NEW."conversionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" c WHERE c.id = NEW."conversionId"
      AND NEW."subscriptionId" IN (c."sourceId", c."targetId") AND c.currency = NEW.currency
  ) THEN RAISE EXCEPTION 'Invalid adjustment origin' USING ERRCODE = '23514'; END IF;
  IF NEW."settlementId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "FinancialEntry" e WHERE e.id = NEW."settlementId"
      AND e."subscriptionId" = NEW."subscriptionId" AND e.currency = NEW.currency
      AND e."conversionId" IS NULL AND e.amount = abs(NEW.amount)
      AND e.kind = CASE WHEN NEW.amount < 0 THEN 'REFUND' ELSE 'COLLECTION' END
  ) THEN RAISE EXCEPTION 'Invalid adjustment settlement' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER adjustment_links BEFORE INSERT OR UPDATE ON "FinancialAdjustment"
FOR EACH ROW EXECUTE FUNCTION check_adjustment_links();

COMMIT;
