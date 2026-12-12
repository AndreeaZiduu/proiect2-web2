-- CreateEnum
CREATE TYPE "PlanType" AS ENUM ('UNLIMITED', 'PACKAGE', 'OFF_PEAK');

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PlanType" NOT NULL,
    "price" DECIMAL NOT NULL,
    "sessionLimit" INTEGER,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "originalExpiryDate" DATE NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionFreeze" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endExclusive" DATE NOT NULL,
    "reason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionFreeze_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Subscription_accountId_idx" ON "Subscription"("accountId");

-- CreateIndex
CREATE INDEX "SubscriptionFreeze_subscriptionId_startDate_idx" ON "SubscriptionFreeze"("subscriptionId", "startDate");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT "SubscriptionFreeze_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT "SubscriptionFreeze_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionFreeze" ADD CONSTRAINT "freeze_dates" CHECK ("startDate" < "endExclusive");
ALTER TABLE "Subscription" ADD CONSTRAINT "subscription_dates" CHECK ("startDate" <= "originalExpiryDate");
ALTER TABLE "SubscriptionPlan" ADD CONSTRAINT "session_limit" CHECK ("sessionLimit" > 0);
