-- CreateTable
CREATE TABLE "Reservation" (
    "id" UUID NOT NULL,
    "occurrenceId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "requestedId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledById" UUID,
    "cancelKey" UUID,
    "cancellationOrigin" TEXT,
    "cancelledClassStart" TIMESTAMPTZ(3),

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservationAllocation" (
    "id" UUID NOT NULL,
    "reservationId" UUID NOT NULL,
    "useId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReservationAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reservation_occurrenceId_cancelledAt_idx" ON "Reservation"("occurrenceId", "cancelledAt");

-- CreateIndex
CREATE INDEX "Reservation_memberId_cancelledAt_idx" ON "Reservation"("memberId", "cancelledAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_createdById_operationKey_key" ON "Reservation"("createdById", "operationKey");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_cancelledById_cancelKey_key" ON "Reservation"("cancelledById", "cancelKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReservationAllocation_useId_key" ON "ReservationAllocation"("useId");

-- CreateIndex
CREATE INDEX "ReservationAllocation_reservationId_startedAt_idx" ON "ReservationAllocation"("reservationId", "startedAt");

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "ClassOccurrence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationAllocation" ADD CONSTRAINT "ReservationAllocation_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationAllocation" ADD CONSTRAINT "ReservationAllocation_useId_fkey" FOREIGN KEY ("useId") REFERENCES "SessionCreditEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX "reservation_active_member_occurrence"
  ON "Reservation" ("memberId", "occurrenceId") WHERE "cancelledAt" IS NULL;
CREATE UNIQUE INDEX "reservation_single_active_allocation"
  ON "ReservationAllocation" ("reservationId") WHERE "endedAt" IS NULL;
ALTER TABLE "Reservation" ADD CONSTRAINT "reservation_cancellation_audit" CHECK (
  ("cancelledAt" IS NULL AND "cancelledById" IS NULL AND "cancelKey" IS NULL AND "cancelledClassStart" IS NULL AND "cancellationOrigin" IS NULL)
  OR ("cancelledAt" IS NOT NULL AND "cancelledAt" >= "createdAt" AND "cancelledById" IS NOT NULL AND "cancelKey" IS NOT NULL
    AND "cancelledClassStart" IS NOT NULL AND "cancelledAt" < "cancelledClassStart"
    AND "cancellationOrigin" IS NOT NULL AND "cancellationOrigin" IN ('MEMBER', 'FREEZE', 'CONVERSION', 'STUDIO'))
);
ALTER TABLE "ReservationAllocation" ADD CONSTRAINT "reservation_allocation_dates"
  CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");

ALTER TABLE "ReservationAllocation" ADD COLUMN "transferId" UUID REFERENCES "SubscriptionConversion"(id) ON DELETE RESTRICT,
  ADD COLUMN "previousId" UUID UNIQUE REFERENCES "ReservationAllocation"(id) ON DELETE RESTRICT,
  ADD CONSTRAINT "reservation_transfer_closed" CHECK ("transferId" IS NULL OR "endedAt" IS NOT NULL);
-- AlterTable
ALTER TABLE "FinancialEntry" ADD COLUMN     "singleSessionId" UUID,
ALTER COLUMN "subscriptionId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RefundObligation" ADD COLUMN     "singleSessionId" UUID,
ALTER COLUMN "conversionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "SingleSessionPurchase" (
    "id" UUID NOT NULL,
    "reservationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "price" DECIMAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "windows" JSONB,
    "voidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SingleSessionPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SingleSessionPurchase_reservationId_key" ON "SingleSessionPurchase"("reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialEntry_singleSessionId_kind_key" ON "FinancialEntry"("singleSessionId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "RefundObligation_singleSessionId_key" ON "RefundObligation"("singleSessionId");

-- AddForeignKey
ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_singleSessionId_fkey" FOREIGN KEY ("singleSessionId") REFERENCES "SingleSessionPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundObligation" ADD CONSTRAINT "RefundObligation_singleSessionId_fkey" FOREIGN KEY ("singleSessionId") REFERENCES "SingleSessionPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SingleSessionPurchase" ADD CONSTRAINT "SingleSessionPurchase_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SingleSessionPurchase" ADD CONSTRAINT "SingleSessionPurchase_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialEntry" ADD CONSTRAINT "financial_entry_origin"
  CHECK (num_nonnulls("subscriptionId", "singleSessionId") = 1
    AND ("singleSessionId" IS NULL OR "conversionId" IS NULL));
ALTER TABLE "RefundObligation" ADD CONSTRAINT "refund_obligation_origin"
  CHECK (num_nonnulls("conversionId", "singleSessionId") = 1);
ALTER TABLE "SingleSessionPurchase" ADD CONSTRAINT "single_session_purchase_terms"
  CHECK (price > 0 AND price < 'Infinity' AND price = trunc(price, 2) AND currency ~ '^[A-Z]{3}$');

CREATE OR REPLACE FUNCTION check_refund_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD."settlementId" IS NOT NULL OR
      (to_jsonb(OLD) - 'settlementId') IS DISTINCT FROM (to_jsonb(NEW) - 'settlementId')) THEN
    RAISE EXCEPTION 'Fixed refund obligation' USING ERRCODE = '23514';
  END IF;
  IF NEW."singleSessionId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "SingleSessionPurchase" s JOIN "Reservation" r ON r.id = s."reservationId"
      JOIN "FinancialEntry" p ON p."singleSessionId" = s.id AND p.kind = 'COLLECTION'
      WHERE s.id = NEW."singleSessionId" AND s.price = NEW.amount AND s.currency = NEW.currency
        AND s."voidedAt" IS NULL AND r."cancelledAt" = NEW."confirmedAt"
        AND p."occurredAt" <= NEW."confirmedAt"
    ) THEN RAISE EXCEPTION 'Invalid single-session refund origin' USING ERRCODE = '23514'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM "SubscriptionConversion" c WHERE c.id = NEW."conversionId"
      AND c.settlement = -NEW.amount AND c.currency = NEW.currency AND c."confirmedAt" = NEW."confirmedAt"
  ) THEN RAISE EXCEPTION 'Invalid refund origin' USING ERRCODE = '23514'; END IF;
  IF NEW."settlementId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "FinancialEntry" e WHERE e.id = NEW."settlementId" AND e.kind = 'REFUND'
      AND e."conversionId" IS NOT DISTINCT FROM NEW."conversionId"
      AND e."singleSessionId" IS NOT DISTINCT FROM NEW."singleSessionId"
      AND e.amount = NEW.amount AND e.currency = NEW.currency
  ) THEN RAISE EXCEPTION 'Invalid refund settlement' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION verify_single_session_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."singleSessionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "SingleSessionPurchase" s JOIN "Reservation" r ON r.id = s."reservationId"
    WHERE s.id = NEW."singleSessionId" AND s.price = NEW.amount AND s.currency = NEW.currency
      AND s."voidedAt" IS NULL AND NEW."occurredAt" >= r."createdAt"
      AND (NEW.kind = 'COLLECTION' OR EXISTS (
        SELECT 1 FROM "RefundObligation" d WHERE d."singleSessionId" = s.id AND d."settlementId" IS NULL
          AND NEW."occurredAt" >= d."confirmedAt"
      ))
  ) THEN RAISE EXCEPTION 'Invalid single-session movement' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER single_session_movement BEFORE INSERT ON "FinancialEntry"
FOR EACH ROW EXECUTE FUNCTION verify_single_session_movement();

CREATE FUNCTION verify_reservation_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."endedAt" IS NOT NULL OR NEW."endedAt" IS NULL OR
        (to_jsonb(OLD) - 'endedAt' - 'transferId') IS DISTINCT FROM
        (to_jsonb(NEW) - 'endedAt' - 'transferId') THEN
      RAISE EXCEPTION 'Reservation allocation history is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW."transferId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "SubscriptionConversion" c JOIN "SessionCreditEntry" e ON e.id = NEW."useId"
      WHERE c.id = NEW."transferId" AND c."sourceId" = e."subscriptionId"
        AND c."confirmedAt" = NEW."endedAt"
    ) THEN RAISE EXCEPTION 'Invalid source allocation transfer' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "SessionCreditEntry" e
    JOIN "Subscription" s ON s.id = e."subscriptionId"
    JOIN "Reservation" r ON r.id = NEW."reservationId"
    JOIN "ClassOccurrence" o ON o.id = r."occurrenceId"
    WHERE e.id = NEW."useId" AND e.kind = 'USE' AND e."reservationId" = NEW.id
      AND s."accountId" = r."memberId" AND e."serviceId" = o."serviceId" AND e."classStart" = o."startsAt"
  ) THEN RAISE EXCEPTION 'Invalid booking allocation' USING ERRCODE = '23514'; END IF;
  IF NEW."previousId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ReservationAllocation" p JOIN "SubscriptionConversion" c ON c.id = p."transferId"
    JOIN "SessionCreditEntry" e ON e.id = NEW."useId"
    WHERE p.id = NEW."previousId" AND p."reservationId" = NEW."reservationId"
      AND e."subscriptionId" = c."targetId" AND NEW."startedAt" = p."endedAt"
  ) THEN RAISE EXCEPTION 'Invalid successor allocation transfer' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_allocation_integrity BEFORE INSERT OR UPDATE ON "ReservationAllocation"
FOR EACH ROW EXECUTE FUNCTION verify_reservation_allocation();
CREATE TRIGGER reservation_allocation_history BEFORE DELETE ON "ReservationAllocation"
FOR EACH ROW EXECUTE FUNCTION protect_conversion_history();
