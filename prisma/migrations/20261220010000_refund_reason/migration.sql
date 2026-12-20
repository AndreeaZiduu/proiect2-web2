BEGIN;

ALTER TABLE "FinancialEntry" ADD COLUMN "reason" TEXT;
ALTER TABLE "FinancialEntry" ADD CONSTRAINT financial_entry_reason_nonempty
  CHECK ("reason" IS NULL OR length(trim("reason")) > 0);

COMMIT;
