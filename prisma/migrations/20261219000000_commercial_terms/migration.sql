BEGIN;
ALTER TABLE "Subscription" ADD COLUMN     "activatedAt" TIMESTAMPTZ(3),
ADD COLUMN     "contractDenominator" DECIMAL,
ADD COLUMN     "contractNumerator" DECIMAL,
ADD COLUMN     "grantedActiveDays" INTEGER,
ADD COLUMN     "offPeakWindows" JSONB,
ADD COLUMN     "planSource" "PlanSource",
ADD COLUMN     "referenceDays" INTEGER,
ADD COLUMN     "referencePrice" DECIMAL,
ADD COLUMN     "validityUnit" "ValidityUnit",
ADD COLUMN     "validityValue" INTEGER;

CREATE TABLE "OffPeakWindow" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "OffPeakWindow_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OffPeakWindow_planId_weekday_startMinute_endMinute_key" ON "OffPeakWindow"("planId", "weekday", "startMinute", "endMinute");

ALTER TABLE "OffPeakWindow" ADD CONSTRAINT "OffPeakWindow_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep legacy OFF_PEAK rows with unknown limits readable. Only configured
-- packs with multiple sessions can receive new access (D-041, D-049).
ALTER TABLE "SubscriptionPlan" DROP CONSTRAINT "catalog_credits",
  ADD CONSTRAINT "catalog_credits" CHECK ("source" IS NULL OR "type" = 'OFF_PEAK'
    OR ("type" = 'PACKAGE') = ("sessionLimit" IS NOT NULL));

ALTER TABLE "OffPeakWindow" ADD CONSTRAINT window_bounds CHECK (
  weekday BETWEEN 1 AND 7 AND "startMinute" >= 0 AND "startMinute" < "endMinute" AND "endMinute" <= 1440
);

ALTER TABLE "Subscription" DROP CONSTRAINT "purchase_terms",
  ADD CONSTRAINT "purchase_terms" CHECK (
    (num_nonnulls("purchasePrice", "currency", "planType", "serviceId", "serviceType",
                  "durationMinutes", "initialSessionLimit") = 0)
    OR (num_nulls("purchasePrice", "currency", "planType", "serviceId", "serviceType",
                  "durationMinutes") = 0
        AND "purchasePrice" >= 0 AND "durationMinutes" > 0
        AND ("planType" = 'OFF_PEAK' OR ("planType" = 'PACKAGE') = ("initialSessionLimit" IS NOT NULL))
        AND ("initialSessionLimit" IS NULL OR "initialSessionLimit" > 0))
  ),
  ADD CONSTRAINT contract_fraction CHECK (
    ("contractNumerator" IS NULL AND "contractDenominator" IS NULL) OR
    ("contractNumerator" IS NOT NULL AND "contractDenominator" IS NOT NULL
     AND "contractNumerator" >= 0 AND "contractNumerator" < 'Infinity'
     AND "contractDenominator" > 0 AND "contractDenominator" < 'Infinity'
     AND trunc("contractNumerator") = "contractNumerator"
     AND trunc("contractDenominator") = "contractDenominator")
  ),
  ADD CONSTRAINT grant_terms CHECK (
    ("validityUnit" IS NULL) = ("validityValue" IS NULL) AND "validityValue" > 0
    AND ("grantedActiveDays" IS NULL) = ("referenceDays" IS NULL)
    AND "grantedActiveDays" > 0 AND "referenceDays" > 0
    AND ("grantedActiveDays" IS NULL OR "planType" = 'UNLIMITED')
    AND "referencePrice" >= 0 AND "referencePrice" < 'Infinity'
    AND ("activatedAt" AT TIME ZONE 'Europe/Bucharest')::date = "startDate"
  ),
  ADD CONSTRAINT purchased_windows CHECK (
    ("offPeakWindows" IS NULL AND ("planType" IS DISTINCT FROM 'OFF_PEAK' OR "initialSessionLimit" IS NULL))
    OR ("offPeakWindows" IS NOT NULL AND "planType" = 'OFF_PEAK' AND "initialSessionLimit" > 1
        AND jsonb_typeof("offPeakWindows") = 'array' AND jsonb_array_length("offPeakWindows") > 0)
  );

COMMIT;
