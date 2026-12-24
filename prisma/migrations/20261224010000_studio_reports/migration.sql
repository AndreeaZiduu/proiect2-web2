BEGIN;

CREATE TABLE "InstructorPayRate" (
  "id" UUID PRIMARY KEY,
  "sequence" BIGSERIAL UNIQUE NOT NULL,
  "instructorId" UUID NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "operatorId" UUID NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "operationKey" UUID NOT NULL,
  "effectiveFrom" DATE NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('PARTICIPANT', 'HOURLY')),
  "rate" DECIMAL NOT NULL CHECK ("rate" >= 0 AND "rate" < 'Infinity' AND "rate" = trunc("rate", 2)),
  "lateCancellationMinutes" INTEGER NOT NULL CHECK ("lateCancellationMinutes" > 0),
  "lateCancellationCompensation" DECIMAL NOT NULL CHECK ("lateCancellationCompensation" >= 0
    AND "lateCancellationCompensation" < 'Infinity'
    AND "lateCancellationCompensation" = trunc("lateCancellationCompensation", 2)),
  "demonstration" BOOLEAN NOT NULL,
  UNIQUE ("operatorId", "operationKey")
);
CREATE INDEX "InstructorPayRate_instructorId_effectiveFrom_sequence_idx"
  ON "InstructorPayRate"("instructorId", "effectiveFrom", "sequence");

CREATE TABLE "ExpiryReminder" (
  "subscriptionId" UUID NOT NULL REFERENCES "Subscription"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "effectiveExpiry" DATE NOT NULL,
  "leadDays" INTEGER NOT NULL CHECK ("leadDays" IN (7, 3, 1)),
  "generatedAt" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("subscriptionId", "effectiveExpiry", "leadDays")
);

COMMIT;
