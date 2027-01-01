-- S-01 : lie chaque session CLI à la version de session du compte.
-- Additive et idempotente. NULL = session antérieure à cette migration.
ALTER TABLE "CliDeviceSession" ADD COLUMN IF NOT EXISTS "tokenVersion" integer;
