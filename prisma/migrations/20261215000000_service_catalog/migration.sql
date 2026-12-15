BEGIN;

CREATE TYPE "ServiceType" AS ENUM ('INDIVIDUAL', 'GROUP');
CREATE TYPE "ValidityUnit" AS ENUM ('DAY', 'WEEK', 'MONTH');
CREATE TYPE "PlanSource" AS ENUM ('NOR', 'ACADEMIC');

CREATE TABLE "Service" (
  "id" UUID PRIMARY KEY,
  "catalogKey" TEXT UNIQUE,
  "name" TEXT NOT NULL,
  "type" "ServiceType" NOT NULL,
  "durationMinutes" INTEGER NOT NULL CHECK ("durationMinutes" > 0)
);

-- Existing rows have no verified service or commercial terms. Do not infer either.
ALTER TABLE "SubscriptionPlan"
  ADD COLUMN "catalogKey" TEXT UNIQUE,
  ADD COLUMN "source" "PlanSource",
  ADD COLUMN "serviceId" UUID REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "currency" VARCHAR(3),
  ADD COLUMN "validityValue" INTEGER,
  ADD COLUMN "validityUnit" "ValidityUnit",
  ADD CONSTRAINT "plan_validity" CHECK (
    ("validityValue" IS NULL AND "validityUnit" IS NULL) OR
    ("validityValue" IS NOT NULL AND "validityValue" > 0 AND "validityUnit" IS NOT NULL)
  ),
  ADD CONSTRAINT "catalog_credits" CHECK (
    "source" IS NULL OR ("type" = 'PACKAGE') = ("sessionLimit" IS NOT NULL)
  );

ALTER TABLE "Subscription"
  ADD COLUMN "purchasePrice" DECIMAL,
  ADD COLUMN "currency" VARCHAR(3),
  ADD COLUMN "initialSessionLimit" INTEGER,
  ADD COLUMN "planType" "PlanType",
  ADD COLUMN "serviceId" UUID REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "serviceType" "ServiceType",
  ADD COLUMN "durationMinutes" INTEGER,
  ADD CONSTRAINT "purchase_terms" CHECK (
    (num_nonnulls("purchasePrice", "currency", "planType", "serviceId", "serviceType",
                  "durationMinutes", "initialSessionLimit") = 0)
    OR (num_nulls("purchasePrice", "currency", "planType", "serviceId", "serviceType",
                  "durationMinutes") = 0
        AND "purchasePrice" >= 0 AND "durationMinutes" > 0
        AND ("planType" = 'PACKAGE') = ("initialSessionLimit" IS NOT NULL)
        AND ("initialSessionLimit" IS NULL OR "initialSessionLimit" > 0))
  );

COMMIT;
