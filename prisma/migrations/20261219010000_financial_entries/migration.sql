BEGIN;
CREATE TABLE "FinancialEntry" (
    "id" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "operatorId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evidence" TEXT,

    CONSTRAINT "FinancialEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinancialEntry_subscriptionId_occurredAt_idx" ON "FinancialEntry"("subscriptionId", "occurredAt");

CREATE UNIQUE INDEX "FinancialEntry_operatorId_operationKey_key" ON "FinancialEntry"("operatorId", "operationKey");

ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialEntry" ADD CONSTRAINT "FinancialEntry_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Never infer a cash movement from Subscription.purchasePrice.
ALTER TABLE "FinancialEntry" ADD CONSTRAINT actual_movement CHECK (
  kind IN ('COLLECTION', 'REFUND') AND amount > 0 AND amount < 'Infinity'
  AND amount = trunc(amount, 2) AND currency ~ '^[A-Z]{3}$'
);

COMMIT;
