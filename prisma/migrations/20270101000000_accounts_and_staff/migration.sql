ALTER TABLE "Account"
  ADD COLUMN "firstName" TEXT,
  ADD COLUMN "lastName" TEXT,
  ADD COLUMN "verificationRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "emailVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "staffManaged" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "AccountLinkKind" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

CREATE TABLE "AccountLink" (
  "accountId" UUID NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE,
  "kind" "AccountLinkKind" NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("accountId", "kind")
);

CREATE TABLE "StaffInvitation" (
  "id" UUID PRIMARY KEY,
  "email" TEXT NOT NULL,
  "role" "Role" NOT NULL CHECK ("role" <> 'MEMBER'),
  "tokenHash" TEXT UNIQUE,
  "issuedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  CHECK (("acceptedAt" IS NULL AND "revokedAt" IS NULL) = ("tokenHash" IS NOT NULL)),
  CHECK ("acceptedAt" IS NULL OR "revokedAt" IS NULL)
);

CREATE UNIQUE INDEX "StaffInvitation_pending_email_role_idx"
  ON "StaffInvitation" ("email", "role") WHERE "tokenHash" IS NOT NULL;
CREATE INDEX "StaffInvitation_issuedAt_idx" ON "StaffInvitation" ("issuedAt");

-- Existing internal notifications have no external delivery pending.
ALTER TABLE "WaitlistNotice" ADD COLUMN "emailPending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ExpiryReminder" ADD COLUMN "emailPending" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "WaitlistNotice_email_pending_idx" ON "WaitlistNotice" ("expiresAt") WHERE "emailPending";
CREATE INDEX "ExpiryReminder_email_pending_idx" ON "ExpiryReminder" ("generatedAt") WHERE "emailPending";
