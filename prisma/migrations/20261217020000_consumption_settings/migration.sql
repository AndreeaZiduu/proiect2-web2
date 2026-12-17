CREATE TABLE "ConsumptionSettings" (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  simultaneous BOOLEAN NOT NULL DEFAULT true,
  policy TEXT NOT NULL DEFAULT 'UNLIMITED_FIRST' CHECK (policy IN ('UNLIMITED_FIRST', 'PACKAGE_FIRST'))
);
INSERT INTO "ConsumptionSettings" (id) VALUES (1);
