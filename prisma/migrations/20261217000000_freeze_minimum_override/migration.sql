-- No previous operation could explicitly authorize a shorter interval.
ALTER TABLE "SubscriptionFreeze"
  ADD COLUMN "overrideMinimumDuration" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "freeze_minimum_audit" CHECK (
    NOT "overrideMinimumDuration" OR length(trim(coalesce(reason, ''))) > 0
  );
