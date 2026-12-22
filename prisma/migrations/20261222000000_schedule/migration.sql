-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassSeries" (
    "id" UUID NOT NULL,
    "firstDate" DATE NOT NULL,
    "repeatThrough" DATE NOT NULL,
    "localTime" TEXT NOT NULL,

    CONSTRAINT "ClassSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassOccurrence" (
    "id" UUID NOT NULL,
    "seriesId" UUID,
    "seriesDate" DATE,
    "roomId" UUID NOT NULL,
    "instructorId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "exception" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "ClassOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBlock" (
    "id" UUID NOT NULL,
    "roomId" UUID,
    "instructorId" UUID,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ScheduleBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassRevision" (
    "id" UUID NOT NULL,
    "occurrenceId" UUID NOT NULL,
    "operatorId" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "before" JSONB NOT NULL,

    CONSTRAINT "ClassRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Room_name_key" ON "Room"("name");

-- CreateIndex
CREATE INDEX "ClassOccurrence_roomId_startsAt_idx" ON "ClassOccurrence"("roomId", "startsAt");

-- CreateIndex
CREATE INDEX "ClassOccurrence_instructorId_startsAt_idx" ON "ClassOccurrence"("instructorId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClassOccurrence_seriesId_seriesDate_key" ON "ClassOccurrence"("seriesId", "seriesDate");

-- AddForeignKey
ALTER TABLE "ClassOccurrence" ADD CONSTRAINT "ClassOccurrence_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ClassSeries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassOccurrence" ADD CONSTRAINT "ClassOccurrence_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassOccurrence" ADD CONSTRAINT "ClassOccurrence_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassOccurrence" ADD CONSTRAINT "ClassOccurrence_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassRevision" ADD CONSTRAINT "ClassRevision_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "ClassOccurrence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassRevision" ADD CONSTRAINT "ClassRevision_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "ClassOccurrence" ADD CONSTRAINT "class_occurrence_terms"
  CHECK ("capacity" > 0 AND "durationMinutes" BETWEEN 1 AND 1500
    AND "endsAt" = "startsAt" + "durationMinutes" * interval '1 minute'
    AND ("seriesId" IS NULL) = ("seriesDate" IS NULL));
ALTER TABLE "ClassSeries" ADD CONSTRAINT "class_series_dates" CHECK ("repeatThrough" >= "firstDate");
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "schedule_block_terms"
  CHECK ("startsAt" < "endsAt" AND ("roomId" IS NULL) <> ("instructorId" IS NULL));
