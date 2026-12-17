BEGIN;
-- NULL preserves an unknown historical term or an unaudited legacy freeze.
ALTER TABLE "SubscriptionPlan" ADD COLUMN "freezeEligible" BOOLEAN;
ALTER TABLE "Subscription" ADD COLUMN "freezeEligible" BOOLEAN;
ALTER TABLE "SubscriptionFreeze"
  ADD COLUMN "overrideAnnualLimit" BOOLEAN,
  ADD COLUMN "excessDays" INTEGER,
  ADD CONSTRAINT "freeze_exception_audit" CHECK (
    ("overrideAnnualLimit" IS NULL AND "excessDays" IS NULL)
    OR ("overrideAnnualLimit" IS NOT NULL AND "excessDays" IS NOT NULL
      AND "excessDays" BETWEEN 0 AND ("endExclusive" - "startDate")
      AND ("overrideAnnualLimit" OR "excessDays" = 0)
      AND (NOT "overrideAnnualLimit" OR length(trim(coalesce(reason, ''))) > 0))
  );
COMMIT;
