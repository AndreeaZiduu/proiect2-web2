BEGIN;

ALTER TABLE "ReservationAllocation" ADD CONSTRAINT "ReservationAllocation_id_reservationId_key"
  UNIQUE ("id", "reservationId");

CREATE TABLE "AttendanceEvent" (
  "id" UUID PRIMARY KEY,
  "sequence" BIGSERIAL UNIQUE NOT NULL,
  "reservationId" UUID NOT NULL REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "allocationId" UUID,
  "operatorId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operationKey" UUID,
  "status" TEXT NOT NULL CHECK ("status" IN ('PRESENT', 'NO_SHOW')),
  "source" TEXT NOT NULL,
  "reason" TEXT,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "AttendanceEvent_allocationId_reservationId_fkey" FOREIGN KEY ("allocationId", "reservationId")
    REFERENCES "ReservationAllocation"("id", "reservationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AttendanceEvent_operatorId_operationKey_key" UNIQUE ("operatorId", "operationKey"),
  CONSTRAINT "AttendanceEvent_source_check" CHECK (
    ("source" = 'SCAN' AND "status" = 'PRESENT' AND "operationKey" IS NOT NULL AND "reason" IS NULL) OR
    ("source" = 'CLOSE' AND "status" = 'NO_SHOW' AND "operationKey" IS NULL AND "reason" IS NULL) OR
    ("source" = 'CORRECTION' AND "operationKey" IS NOT NULL AND "reason" IS NOT NULL AND btrim("reason") <> '')
  )
);
CREATE INDEX "AttendanceEvent_reservationId_sequence_idx"
  ON "AttendanceEvent"("reservationId", "sequence");
CREATE UNIQUE INDEX "AttendanceEvent_initial_key"
  ON "AttendanceEvent"("reservationId") WHERE "source" IN ('SCAN', 'CLOSE');

CREATE TABLE "ClassAttendanceClosure" (
  "occurrenceId" UUID PRIMARY KEY REFERENCES "ClassOccurrence"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operatorId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operationKey" UUID NOT NULL,
  "closedAt" TIMESTAMPTZ(3) NOT NULL,
  "present" INTEGER NOT NULL CHECK ("present" >= 0),
  "noShows" INTEGER NOT NULL CHECK ("noShows" >= 0),
  CONSTRAINT "ClassAttendanceClosure_operatorId_operationKey_key" UNIQUE ("operatorId", "operationKey")
);

CREATE TABLE "NoShowSettings" (
  "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
  "enabled" BOOLEAN NOT NULL,
  "threshold" INTEGER NOT NULL CHECK ("threshold" > 0),
  "windowDays" INTEGER NOT NULL CHECK ("windowDays" > 0),
  "restrictionDays" INTEGER NOT NULL CHECK ("restrictionDays" > 0),
  "attendanceStartsAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "NoShowSettings"(id,enabled,threshold,"windowDays","restrictionDays") VALUES (1, TRUE, 3, 30, 7);

CREATE TABLE "BookingScheduleNotice" (
  "reservationId" UUID NOT NULL REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "revisionId" UUID NOT NULL REFERENCES "ClassRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "durationMinutes" INTEGER NOT NULL CHECK ("durationMinutes" > 0),
  "roomId" UUID NOT NULL,
  "instructorId" UUID NOT NULL,
  PRIMARY KEY ("reservationId", "revisionId")
);

CREATE TABLE "NoShowPolicyChange" (
  "operatorId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operationKey" UUID NOT NULL,
  "policy" JSONB NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("operatorId", "operationKey")
);

COMMIT;
