BEGIN;
ALTER TABLE "Subscription" ADD COLUMN     "replacedAt" TIMESTAMPTZ(3),
ADD COLUMN     "rootSubscriptionId" UUID;

ALTER TABLE "SubscriptionFreeze" ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "conversionId" UUID,
ADD COLUMN     "processedAt" TIMESTAMPTZ(3),
ADD COLUMN     "transferredToId" UUID;

ALTER TABLE "FinancialEntry" ADD COLUMN     "conversionId" UUID;

CREATE TABLE "SubscriptionConversion" (
    "id" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "operatorId" UUID NOT NULL,
    "operatorRole" "Role" NOT NULL,
    "accountId" UUID NOT NULL,
    "rootSubscriptionId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "resetApplied" BOOLEAN NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "sourceExpiry" DATE NOT NULL,
    "targetExpiry" DATE NOT NULL,
    "direction" TEXT NOT NULL,
    "sourceReferencePrice" DECIMAL NOT NULL,
    "targetReferencePrice" DECIMAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "grantedUnits" INTEGER NOT NULL,
    "consumedUnits" INTEGER NOT NULL,
    "differenceNumerator" DECIMAL NOT NULL,
    "differenceDenominator" DECIMAL NOT NULL,
    "previousNumerator" DECIMAL NOT NULL,
    "previousDenominator" DECIMAL NOT NULL,
    "remainderNumerator" DECIMAL NOT NULL,
    "remainderDenominator" DECIMAL NOT NULL,
    "settlement" DECIMAL NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "SubscriptionConversion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubscriptionConversion_sourceId_key" ON "SubscriptionConversion"("sourceId");

CREATE UNIQUE INDEX "SubscriptionConversion_targetId_key" ON "SubscriptionConversion"("targetId");

CREATE INDEX "SubscriptionConversion_rootSubscriptionId_confirmedAt_idx" ON "SubscriptionConversion"("rootSubscriptionId", "confirmedAt");

CREATE UNIQUE INDEX "SubscriptionConversion_operatorId_operationKey_key" ON "SubscriptionConversion"("operatorId", "operationKey");

CREATE UNIQUE INDEX "conversion_source_identity" ON "SubscriptionConversion"("sourceId", "rootSubscriptionId", "accountId", "serviceId");

CREATE UNIQUE INDEX "conversion_target_identity" ON "SubscriptionConversion"("targetId", "rootSubscriptionId", "accountId", "serviceId");

CREATE INDEX "Subscription_rootSubscriptionId_idx" ON "Subscription"("rootSubscriptionId");

CREATE UNIQUE INDEX "Subscription_id_accountId_key" ON "Subscription"("id", "accountId");

CREATE UNIQUE INDEX "subscription_chain_identity" ON "Subscription"("id", "rootSubscriptionId", "accountId", "serviceId");

CREATE UNIQUE INDEX "SubscriptionFreeze_transferredToId_key" ON "SubscriptionFreeze"("transferredToId");

CREATE UNIQUE INDEX "FinancialEntry_conversionId_key" ON "FinancialEntry"("conversionId");

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_rootSubscriptionId_accountId_fkey" FOREIGN KEY ("rootSubscriptionId", "accountId") REFERENCES "Subscription"("id", "accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT "SubscriptionFreeze_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "SubscriptionConversion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT "SubscriptionFreeze_transferredToId_fkey" FOREIGN KEY ("transferredToId") REFERENCES "SubscriptionFreeze"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "SubscriptionConversion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionConversion" ADD CONSTRAINT "SubscriptionConversion_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionConversion" ADD CONSTRAINT "conversion_source" FOREIGN KEY ("sourceId", "rootSubscriptionId", "accountId", "serviceId") REFERENCES "Subscription"("id", "rootSubscriptionId", "accountId", "serviceId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SubscriptionConversion" ADD CONSTRAINT "conversion_target" FOREIGN KEY ("targetId", "rootSubscriptionId", "accountId", "serviceId") REFERENCES "Subscription"("id", "rootSubscriptionId", "accountId", "serviceId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Old purchases stay unlinked until their chain can be established.
ALTER TABLE "Subscription" ADD CONSTRAINT chain_terms CHECK (
  ("replacedAt" IS NULL OR "replacedAt" >= "activatedAt")
  AND ("rootSubscriptionId" IS NULL OR
    ("referencePrice" IS NOT NULL AND "contractNumerator" IS NOT NULL
     AND "planType" IS NOT NULL AND ("planType" = 'UNLIMITED' OR coalesce("initialSessionLimit", 0) > 1)))
);

CREATE UNIQUE INDEX one_reset_per_chain ON "SubscriptionConversion" ("rootSubscriptionId") WHERE "resetApplied";

ALTER TABLE "SubscriptionConversion"
  ADD CONSTRAINT reset_at_root CHECK (
    "targetId" <> "rootSubscriptionId" AND "sourceId" <> "targetId"
    AND "resetApplied" = ("sourceId" = "rootSubscriptionId")
  ),
  ADD CONSTRAINT commercial_direction CHECK (
    "sourceReferencePrice" >= 0 AND "sourceReferencePrice" < 'Infinity'
    AND "targetReferencePrice" >= 0 AND "targetReferencePrice" < 'Infinity'
    AND direction = CASE WHEN "targetReferencePrice" > "sourceReferencePrice" THEN 'UPGRADE'
                         WHEN "targetReferencePrice" < "sourceReferencePrice" THEN 'DOWNGRADE'
                         ELSE 'EQUIVALENT' END
    AND ("operatorRole" = 'MANAGER' OR
        ("operatorRole" = 'RECEPTIONIST' AND direction <> 'DOWNGRADE' AND settlement >= 0))
  ),
  ADD CONSTRAINT conversion_terms CHECK (
    currency ~ '^[A-Z]{3}$' AND abs(settlement) < 'Infinity' AND settlement = trunc(settlement, 2)
    AND ("confirmedAt" AT TIME ZONE 'Europe/Bucharest')::date = "effectiveDate"
    AND "effectiveDate" < "sourceExpiry" AND "effectiveDate" < "targetExpiry"
    AND "consumedUnits" >= 0 AND "consumedUnits" < "grantedUnits"
    AND jsonb_typeof(snapshot) = 'object'
  ),
  ADD CONSTRAINT exact_fractions CHECK (
    "differenceDenominator" > 0 AND "previousDenominator" > 0 AND "remainderDenominator" > 0
    AND greatest(abs("differenceNumerator"), "differenceDenominator", "previousDenominator", "remainderDenominator") < 'Infinity'
    AND trunc("differenceNumerator") = "differenceNumerator" AND trunc("differenceDenominator") = "differenceDenominator"
    AND trunc("previousNumerator") = "previousNumerator" AND trunc("previousDenominator") = "previousDenominator"
    AND trunc("remainderNumerator") = "remainderNumerator" AND trunc("remainderDenominator") = "remainderDenominator"
    AND abs("previousNumerator") * 2 <= "previousDenominator"
    AND abs("remainderNumerator") * 2 <= "remainderDenominator"
    AND (NOT "resetApplied" OR "previousNumerator" = 0)
    -- D + previous carry = 100 * settlement + next carry, with no division.
    AND ("differenceNumerator" * "previousDenominator" + "previousNumerator" * "differenceDenominator")
        * "remainderDenominator"
      = (100 * settlement * "remainderDenominator" + "remainderNumerator")
        * "differenceDenominator" * "previousDenominator"
    AND (2 * abs("remainderNumerator") < "remainderDenominator" OR
         sign("remainderNumerator") * sign(settlement) = -1)
  );

-- Each non-root source must already have been granted by its predecessor.
-- Composite foreign keys also require the same root, owner and service.
CREATE FUNCTION check_conversion_chain() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW."resetApplied" AND NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" p WHERE p."targetId" = NEW."sourceId"
      AND p."rootSubscriptionId" = NEW."rootSubscriptionId" AND p."confirmedAt" <= NEW."confirmedAt"
      AND p."remainderNumerator" * NEW."previousDenominator" = NEW."previousNumerator" * p."remainderDenominator"
  ) THEN RAISE EXCEPTION 'Missing or inconsistent predecessor' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM "Subscription" s JOIN "Subscription" t ON s."planId" = t."planId"
             WHERE s.id = NEW."sourceId" AND t.id = NEW."targetId") THEN
    RAISE EXCEPTION 'Same plan' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conversion_chain BEFORE INSERT ON "SubscriptionConversion"
FOR EACH ROW EXECUTE FUNCTION check_conversion_chain();

ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT freeze_disposition CHECK (
  num_nonnulls("conversionId", "processedAt", "transferredToId", "cancellationReason") = 0
  OR ("conversionId" IS NOT NULL AND "processedAt" IS NOT NULL
    AND num_nonnulls("transferredToId", "cancellationReason") = 1
    AND ("transferredToId" IS NULL OR "transferredToId" <> id)
    AND ("cancellationReason" IS NULL OR length(trim("cancellationReason")) > 0))
);

CREATE FUNCTION check_freeze_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."conversionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" c
    LEFT JOIN "SubscriptionFreeze" f ON f.id = NEW."transferredToId"
    WHERE c.id = NEW."conversionId" AND c."sourceId" = NEW."subscriptionId"
      AND (NEW."transferredToId" IS NULL OR (f."subscriptionId" = c."targetId"
        AND f."startDate" = NEW."startDate" AND f."endExclusive" = NEW."endExclusive"))
  ) THEN RAISE EXCEPTION 'Invalid freeze transfer' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER freeze_transfer BEFORE INSERT OR UPDATE ON "SubscriptionFreeze"
FOR EACH ROW EXECUTE FUNCTION check_freeze_transfer();

-- Approved adjustments append records instead of rewriting history.
CREATE FUNCTION protect_conversion_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Confirmed history is immutable' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER confirmed_conversion BEFORE UPDATE OR DELETE ON "SubscriptionConversion"
FOR EACH ROW EXECUTE FUNCTION protect_conversion_history();
CREATE TRIGGER confirmed_movement BEFORE UPDATE OR DELETE ON "FinancialEntry"
FOR EACH ROW EXECUTE FUNCTION protect_conversion_history();

COMMIT;
