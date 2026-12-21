BEGIN;
CREATE TABLE "ContractCorrection" (
    "adjustmentId" UUID NOT NULL,
    "rootSubscriptionId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "freezeId" UUID NOT NULL,
    "previousAdjustmentId" UUID,
    "baseExpiryDate" DATE NOT NULL,
    "contractNumerator" DECIMAL NOT NULL,
    "contractDenominator" DECIMAL NOT NULL,
    "grantedActiveDays" INTEGER,
    "referenceDays" INTEGER,
    "remainderNumerator" DECIMAL NOT NULL,
    "remainderDenominator" DECIMAL NOT NULL,

    CONSTRAINT "ContractCorrection_pkey" PRIMARY KEY ("adjustmentId")
);
CREATE UNIQUE INDEX "ContractCorrection_freezeId_key" ON "ContractCorrection"("freezeId");
CREATE UNIQUE INDEX "ContractCorrection_previousAdjustmentId_key" ON "ContractCorrection"("previousAdjustmentId");
CREATE INDEX "ContractCorrection_rootSubscriptionId_idx" ON "ContractCorrection"("rootSubscriptionId");
CREATE INDEX "ContractCorrection_subscriptionId_idx" ON "ContractCorrection"("subscriptionId");
ALTER TABLE "ContractCorrection" ADD CONSTRAINT "ContractCorrection_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "FinancialAdjustment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ContractCorrection" ADD CONSTRAINT "ContractCorrection_rootSubscriptionId_fkey" FOREIGN KEY ("rootSubscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ContractCorrection" ADD CONSTRAINT "ContractCorrection_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ContractCorrection" ADD CONSTRAINT "ContractCorrection_freezeId_fkey" FOREIGN KEY ("freezeId") REFERENCES "SubscriptionFreeze"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ContractCorrection" ADD CONSTRAINT "ContractCorrection_previousAdjustmentId_fkey" FOREIGN KEY ("previousAdjustmentId") REFERENCES "ContractCorrection"("adjustmentId") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX contract_correction_first_per_root ON "ContractCorrection" ("rootSubscriptionId")
  WHERE "previousAdjustmentId" IS NULL;
ALTER TABLE "ContractCorrection" ADD CONSTRAINT exact_corrected_grant CHECK (
  "contractNumerator" > 0 AND "contractDenominator" > 0 AND "remainderDenominator" > 0
  AND greatest("contractNumerator","contractDenominator","remainderDenominator") < 'Infinity'
  AND trunc("contractNumerator") = "contractNumerator" AND trunc("contractDenominator") = "contractDenominator"
  AND trunc("remainderNumerator") = "remainderNumerator" AND trunc("remainderDenominator") = "remainderDenominator"
  AND 2 * abs("remainderNumerator") <= "remainderDenominator"
  AND "previousAdjustmentId" IS DISTINCT FROM "adjustmentId"
);

CREATE FUNCTION check_corrected_grant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a "FinancialAdjustment";
  s jsonb;
  g jsonb;
  r jsonb;
  prior uuid;
BEGIN
  SELECT * INTO STRICT a FROM "FinancialAdjustment" WHERE id = NEW."adjustmentId";
  s := a.snapshot;
  g := s #> '{corrected,subscriptions,-1}';
  r := s #> '{corrected,conversions,-1,exactBani,remainder}';
  IF jsonb_array_length(s #> '{corrected,conversions}') = 0 THEN
    r := '{"numerator":"0","denominator":"1"}';
  END IF;
  SELECT c."adjustmentId" INTO prior FROM "ContractCorrection" c
    JOIN "FinancialAdjustment" p ON p.id = c."adjustmentId"
    WHERE c."rootSubscriptionId" = NEW."rootSubscriptionId"
      AND NOT EXISTS (SELECT FROM "ContractCorrection" n WHERE n."previousAdjustmentId" = c."adjustmentId")
      AND p."recordedAt" <= a."recordedAt";
  IF prior IS DISTINCT FROM NEW."previousAdjustmentId" OR NOT EXISTS (
    SELECT FROM "Subscription" root
    JOIN "Subscription" tip ON tip."rootSubscriptionId" = root.id
    JOIN "SubscriptionFreeze" f ON f.id = NEW."freezeId"
    JOIN "Subscription" owner ON owner.id = f."subscriptionId" AND owner."rootSubscriptionId" = root.id
    WHERE root.id = NEW."rootSubscriptionId" AND root.id = root."rootSubscriptionId"
      AND tip.id = NEW."subscriptionId" AND tip."replacedAt" IS NULL AND tip."activatedAt" <= a."recordedAt"
      AND a."subscriptionId" = root.id AND a.currency = root.currency AND a."conversionId" IS NULL
      AND a."settlementId" IS NULL AND EXISTS (
        SELECT FROM "FinancialEntry" e WHERE e.id = a."originalEntryId" AND e.kind = 'COLLECTION'
          AND e."conversionId" IS NULL AND e."occurredAt" <= a."recordedAt"
          AND s->>'originalEntryId' = e.id::text AND s->'receiptIds' ? e.id::text
          AND NOT EXISTS (SELECT FROM "FinancialAdjustment" adj WHERE adj."settlementId" = e.id OR
            (adj."originalEntryId" = e.id AND adj.snapshot->>'action' = 'REPORT')))
      AND f."processedAt" IS NULL AND f."createdAt" = a."recordedAt"
      AND root.id::text = s #>> '{request,rootSubscriptionId}'
      AND a.id::text = s #>> '{result,adjustmentId}' AND f.id::text = s #>> '{result,freezeId}'
      AND a.currency = s #>> '{corrected,currency}' AND a.currency = s #>> '{before,currency}'
      AND a.currency = s #>> '{result,currency}'
      AND jsonb_typeof(s #> '{calculation,settlementChanges}') = 'array'
      AND jsonb_typeof(s #> '{before,conversions}') = 'array'
      AND jsonb_array_length(s #> '{before,conversions}') = jsonb_array_length(s #> '{corrected,conversions}')
      AND jsonb_array_length(s #> '{calculation,settlementChanges}') = (
        SELECT count(*) FROM jsonb_array_elements(s #> '{corrected,conversions}') WITH ORDINALITY t(v,i)
        WHERE i >= (SELECT j FROM jsonb_array_elements(s #> '{before,subscriptions}') WITH ORDINALITY u(b,j)
          WHERE b->>'subscriptionId' = owner.id::text))
      AND NOT EXISTS (
        SELECT FROM jsonb_array_elements(s #> '{calculation,settlementChanges}') v
        WHERE NOT EXISTS (
          SELECT FROM jsonb_array_elements(s #> '{before,conversions}') b,
            jsonb_array_elements(s #> '{corrected,conversions}') d
          WHERE b->>'conversionId' = v->>'conversionId' AND d->>'conversionId' = v->>'conversionId'
            AND b->>'settlement' = v->>'before' AND d->>'settlement' = v->>'corrected'
            AND (v->>'corrected')::numeric - (v->>'before')::numeric = (v->>'difference')::numeric))
      AND jsonb_array_length(s #> '{calculation,settlementChanges}') = (
        SELECT count(DISTINCT v->>'conversionId') FROM jsonb_array_elements(s #> '{calculation,settlementChanges}') v)
      AND EXISTS (SELECT FROM jsonb_array_elements(s #> '{corrected,subscriptions}') grant_row,
        jsonb_array_elements(grant_row->'freezes') interval_row
        WHERE grant_row->>'subscriptionId' = owner.id::text AND interval_row->>'id' = f.id::text
          AND (interval_row->>'startDate')::date = f."startDate" AND (interval_row->>'endExclusive')::date = f."endExclusive")
      AND f."createdById" = a."operatorId" AND f.reason = a.reason
      AND f."startDate" = (s #>> '{request,startDate}')::date
      AND f."endExclusive" = (s #>> '{request,endExclusive}')::date
      AND f."subscriptionId"::text = s #>> '{request,subscriptionId}'
      AND f."overrideMinimumDuration" = (s #>> '{request,overrideMinimumDuration}')::boolean
      AND f."overrideAnnualLimit" = (s #>> '{request,overrideAnnualLimit}')::boolean
      AND a.reason = s #>> '{request,reason}'
      AND s @> '{"action":"RETROACTIVE","version":1,"kind":"OMITTED_FREEZE","approval":{"role":"MANAGER"}}'
      AND s->'identity' = jsonb_build_object('adjustmentId',a.id,'freezeId',f.id,'previousAdjustmentId',prior,
        'currentSubscriptionId',tip.id,'currency',a.currency)
      AND a."operatorId"::text = s #>> '{approval,operatorId}'
      AND a."recordedAt" = (s #>> '{approval,approvedAt}')::timestamptz
      AND root.id::text = s #>> '{corrected,rootSubscriptionId}'
      AND root.id::text = s #>> '{before,rootSubscriptionId}'
      AND tip.id::text = s #>> '{corrected,currentSubscriptionId}'
      AND tip.id::text = g->>'subscriptionId'
      AND a.amount = (s #>> '{calculation,economicDifference}')::numeric
      AND a.amount = (s #>> '{result,amount}')::numeric
      AND a.amount = (SELECT coalesce(sum((v->>'difference')::numeric),0)
                       FROM jsonb_array_elements(s #> '{calculation,settlementChanges}') v)
      AND NEW."baseExpiryDate" = (g->>'originalExpiryDate')::date
      AND NEW."contractNumerator" = (g #>> '{contractValue,numerator}')::numeric
      AND NEW."contractDenominator" = (g #>> '{contractValue,denominator}')::numeric
      AND NEW."remainderNumerator" = (r->>'numerator')::numeric
      AND NEW."remainderDenominator" = (r->>'denominator')::numeric
      AND CASE WHEN tip."planType" = 'UNLIMITED' THEN
        NEW."grantedActiveDays" = (g->>'grantedUnits')::int AND NEW."grantedActiveDays" > 0
        AND NEW."referenceDays" = (g->>'referenceDays')::int AND NEW."referenceDays" = tip."referenceDays"
      ELSE NEW."grantedActiveDays" IS NULL AND NEW."referenceDays" IS NULL END
  ) THEN RAISE EXCEPTION 'Invalid correction' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER corrected_grant BEFORE INSERT ON "ContractCorrection"
FOR EACH ROW EXECUTE FUNCTION check_corrected_grant();
CREATE TRIGGER immutable_grant BEFORE UPDATE OR DELETE ON "ContractCorrection"
FOR EACH ROW EXECUTE FUNCTION protect_conversion_history();

CREATE FUNCTION require_corrected_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.snapshot @> '{"kind":"OMITTED_FREEZE","version":1}' AND NOT EXISTS (
    SELECT FROM "ContractCorrection" WHERE "adjustmentId" = NEW.id
  ) THEN RAISE EXCEPTION 'Missing corrected grant' USING ERRCODE = '23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER correction_pair AFTER INSERT OR UPDATE ON "FinancialAdjustment"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_corrected_grant();

CREATE FUNCTION protect_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'FinancialAdjustment' THEN
    IF OLD.snapshot @> '{"kind":"OMITTED_FREEZE","version":1}' OR NEW.snapshot @> '{"kind":"OMITTED_FREEZE","version":1}' THEN
      IF TG_OP = 'UPDATE' AND OLD."settlementId" IS NULL AND NEW."settlementId" IS NOT NULL
         AND OLD.amount <> 0 AND to_jsonb(OLD)-'settlementId' = to_jsonb(NEW)-'settlementId'
         AND EXISTS (SELECT FROM "FinancialEntry" WHERE id = NEW."settlementId" AND "occurredAt" >= OLD."recordedAt")
      THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'Immutable approval' USING ERRCODE = '23514';
    END IF;
  ELSIF EXISTS (SELECT FROM "ContractCorrection" WHERE "freezeId" = OLD.id) THEN
    IF TG_OP = 'DELETE' OR OLD."processedAt" IS NOT NULL OR
      to_jsonb(OLD) - ARRAY['processedAt','conversionId','transferredToId','cancellationReason'] <>
      to_jsonb(NEW) - ARRAY['processedAt','conversionId','transferredToId','cancellationReason']
    THEN RAISE EXCEPTION 'Immutable omitted freeze' USING ERRCODE = '23514'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER immutable_approval BEFORE UPDATE OR DELETE ON "FinancialAdjustment"
FOR EACH ROW EXECUTE FUNCTION protect_correction();
CREATE TRIGGER immutable_omission BEFORE UPDATE OR DELETE ON "SubscriptionFreeze"
FOR EACH ROW EXECUTE FUNCTION protect_correction();

CREATE OR REPLACE FUNCTION check_conversion_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  c "ContractCorrection";
BEGIN
  SELECT * INTO c FROM "ContractCorrection" x WHERE x."subscriptionId" = NEW."sourceId"
    AND NOT EXISTS (SELECT FROM "ContractCorrection" n WHERE n."previousAdjustmentId" = x."adjustmentId");
  IF (NEW.snapshot->>'correctionId') IS DISTINCT FROM c."adjustmentId"::text OR
    EXISTS (SELECT FROM "FinancialAdjustment" a WHERE a.id = c."adjustmentId" AND a."recordedAt" > NEW."confirmedAt")
  THEN RAISE EXCEPTION 'Invalid correction version' USING ERRCODE = '23514'; END IF;
  IF NOT NEW."resetApplied" AND NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" p WHERE p."targetId" = NEW."sourceId"
      AND p."rootSubscriptionId" = NEW."rootSubscriptionId" AND p."confirmedAt" <= NEW."confirmedAt"
      AND coalesce(c."remainderNumerator",p."remainderNumerator") * NEW."previousDenominator"
        = NEW."previousNumerator" * coalesce(c."remainderDenominator",p."remainderDenominator")
  ) THEN RAISE EXCEPTION 'Missing or inconsistent predecessor' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM "Subscription" s JOIN "Subscription" t ON s."planId" = t."planId"
             WHERE s.id = NEW."sourceId" AND t.id = NEW."targetId") THEN
    RAISE EXCEPTION 'Same plan' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
COMMIT;
