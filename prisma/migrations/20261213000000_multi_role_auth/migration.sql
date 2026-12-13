BEGIN;
CREATE TYPE "Role" AS ENUM ('MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER');
ALTER TABLE "Account" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Session" ADD COLUMN "activeRole" "Role";
CREATE TABLE "AccountRole" (
  "accountId" UUID NOT NULL REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "role" "Role" NOT NULL,
  PRIMARY KEY ("accountId", "role")
);

-- Revocation survives subsequent re-grant or reactivation.
CREATE FUNCTION clear_revoked_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Session" SET "activeRole" = NULL
  WHERE "accountId" = OLD."accountId" AND "activeRole" = OLD.role;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_session_role AFTER DELETE OR UPDATE ON "AccountRole"
FOR EACH ROW EXECUTE FUNCTION clear_revoked_role();

CREATE FUNCTION invalidate_disabled_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "Session" WHERE "accountId" = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER disable_account AFTER UPDATE OF enabled ON "Account"
FOR EACH ROW WHEN (NOT NEW.enabled) EXECUTE FUNCTION invalidate_disabled_sessions();
COMMIT;
