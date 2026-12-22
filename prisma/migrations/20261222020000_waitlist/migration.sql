-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" UUID NOT NULL,
    "position" BIGSERIAL NOT NULL,
    "occurrenceId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "signupKey" UUID NOT NULL,
    "withdrawalKey" UUID,
    "selectedId" UUID,
    "singleSessionPlanId" UUID,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "signedUpAt" TIMESTAMPTZ(3) NOT NULL,
    "offeredAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),
    "reservationId" UUID,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistNotice" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "classStartsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "WaitlistNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistSettings" (
    "id" INTEGER NOT NULL,
    "longAboveMinutes" INTEGER NOT NULL,
    "mediumFromMinutes" INTEGER NOT NULL,
    "shortFromMinutes" INTEGER NOT NULL,
    "offerMinutes" INTEGER[],

    CONSTRAINT "WaitlistSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_position_key" ON "WaitlistEntry"("position");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_reservationId_key" ON "WaitlistEntry"("reservationId");

-- CreateIndex
CREATE INDEX "WaitlistEntry_occurrenceId_status_position_idx" ON "WaitlistEntry"("occurrenceId", "status", "position");

-- CreateIndex
CREATE INDEX "WaitlistEntry_memberId_position_idx" ON "WaitlistEntry"("memberId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_memberId_signupKey_key" ON "WaitlistEntry"("memberId", "signupKey");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_memberId_withdrawalKey_key" ON "WaitlistEntry"("memberId", "withdrawalKey");

-- CreateIndex
CREATE INDEX "WaitlistNotice_entryId_createdAt_idx" ON "WaitlistNotice"("entryId", "createdAt");

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "ClassOccurrence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistNotice" ADD CONSTRAINT "WaitlistNotice_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WaitlistEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX "waitlist_one_active_entry"
  ON "WaitlistEntry" ("occurrenceId", "memberId") WHERE status IN ('WAITING', 'OFFERED');
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "waitlist_state" CHECK (
  status IN ('WAITING', 'OFFERED', 'CONFIRMED', 'WITHDRAWN', 'EXPIRED', 'REVOKED')
  AND (("offeredAt" IS NULL AND "expiresAt" IS NULL)
    OR ("offeredAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "expiresAt" > "offeredAt"))
  AND (status <> 'OFFERED' OR "offeredAt" IS NOT NULL)
  AND ((status = 'CONFIRMED') = ("reservationId" IS NOT NULL))
  AND ((status IN ('WAITING', 'OFFERED')) = ("closedAt" IS NULL))
  AND ((status = 'WITHDRAWN') = ("withdrawalKey" IS NOT NULL))
  AND num_nonnulls("selectedId", "singleSessionPlanId") <= 1
);
ALTER TABLE "WaitlistSettings" ADD CONSTRAINT "waitlist_settings_terms" CHECK (
  id = 1 AND "longAboveMinutes" > "mediumFromMinutes" AND "mediumFromMinutes" > "shortFromMinutes"
  AND "shortFromMinutes" > 0 AND cardinality("offerMinutes") = 4
  AND array_position("offerMinutes", NULL) IS NULL AND 0 < ALL ("offerMinutes")
);
INSERT INTO "WaitlistSettings" VALUES (1, 120, 30, 10, ARRAY[30, 15, 5, 2]);

CREATE FUNCTION verify_waitlist_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status NOT IN ('WAITING', 'OFFERED')
    OR (to_jsonb(OLD) - ARRAY['status','offeredAt','expiresAt','closedAt','withdrawalKey','reservationId'])
    IS DISTINCT FROM
    (to_jsonb(NEW) - ARRAY['status','offeredAt','expiresAt','closedAt','withdrawalKey','reservationId'])
    OR (OLD.status = 'OFFERED' AND (NEW.status = 'WAITING'
      OR NEW."offeredAt" IS DISTINCT FROM OLD."offeredAt" OR NEW."expiresAt" > OLD."expiresAt"))
    OR (OLD.status = 'WAITING' AND NEW.status = 'CONFIRMED') THEN
    RAISE EXCEPTION 'Invalid waitlist transition' USING ERRCODE = '23514';
  END IF;
  IF NEW."reservationId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Reservation" r
    WHERE r.id = NEW."reservationId" AND r."occurrenceId" = NEW."occurrenceId" AND r."memberId" = NEW."memberId"
      AND r."createdAt" >= NEW."offeredAt" AND r."createdAt" < NEW."expiresAt"
  ) THEN RAISE EXCEPTION 'Invalid waitlist reservation' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER waitlist_transition BEFORE UPDATE ON "WaitlistEntry"
FOR EACH ROW EXECUTE FUNCTION verify_waitlist_transition();
