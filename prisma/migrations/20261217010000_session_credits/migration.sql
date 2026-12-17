CREATE TABLE "SessionCreditEntry" (
  id UUID PRIMARY KEY,
  "reservationId" UUID NOT NULL,
  "subscriptionId" UUID NOT NULL REFERENCES "Subscription"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kind TEXT NOT NULL,
  "serviceId" UUID NOT NULL,
  "classStart" TIMESTAMPTZ(3) NOT NULL,
  "cancelledAt" TIMESTAMPTZ(3),
  CHECK ((kind = 'REFUND') = ("cancelledAt" IS NOT NULL)),
  "selectedId" UUID,
  "reversalOfId" UUID UNIQUE,
  "originalKind" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" UUID NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("reservationId", kind),
  UNIQUE (id, "reservationId", "subscriptionId", kind),
  CHECK ("selectedId" IS NULL OR "selectedId" = "subscriptionId"),
  CHECK ((kind = 'USE' AND "reversalOfId" IS NULL AND "originalKind" IS NULL)
      OR (kind = 'REFUND' AND "reversalOfId" IS NOT NULL AND "originalKind" IS NOT DISTINCT FROM 'USE')),
  FOREIGN KEY ("reversalOfId", "reservationId", "subscriptionId", "originalKind")
    REFERENCES "SessionCreditEntry"(id, "reservationId", "subscriptionId", kind)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "SessionCreditEntry_subscriptionId_createdAt_idx" ON "SessionCreditEntry" ("subscriptionId", "createdAt");
