-- ============================================================================
-- Migration: 20261208110000_office_contacts
--
-- UI Stage 2: the applicant's status page names the offices verifying the
-- application (institute first, then the district office, then the state
-- office) with each office's helpdesk contact. Office helpdesks only: never
-- an officer's own name, email or phone.
--
-- 1. institutions gains helpdesk_email / helpdesk_phone / helpdesk_hours.
-- 2. nodal_offices: one row per district office and per state office.
--    Reference data, no personal data, so no RLS (like institutions): the
--    api may only read it (SELECT), rows are written by migrations and the
--    demo seed as the owner. Audited like institutions.
-- 3. Backfill for the institutions already registered (a restored older
--    backup gets contacts without re-seeding). Every value is SYNTHETIC
--    (example.org addresses, +91 00000 numbers that cannot be dialled).
--    The demo seed runs the same backfill after writing its institutions.
--
-- Safe to run again (IF NOT EXISTS, triggers dropped first, ON CONFLICT DO
-- NOTHING); no function is created, so pg_restore --clean leaves it intact.
-- ============================================================================

-- 1.
ALTER TABLE "institutions"
  ADD COLUMN IF NOT EXISTS "helpdesk_email" TEXT,
  ADD COLUMN IF NOT EXISTS "helpdesk_phone" TEXT,
  ADD COLUMN IF NOT EXISTS "helpdesk_hours" TEXT;

-- 2.
CREATE TABLE IF NOT EXISTS "nodal_offices" (
  "id"             UUID           NOT NULL DEFAULT gen_random_uuid(),
  "level"          TEXT           NOT NULL,
  "state"          TEXT           NOT NULL,
  "district"       TEXT           NOT NULL DEFAULT '',
  "name"           TEXT           NOT NULL,
  "helpdesk_email" TEXT,
  "helpdesk_phone" TEXT,
  "helpdesk_hours" TEXT,
  "is_active"      BOOLEAN        NOT NULL DEFAULT true,
  "created_at"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "nodal_offices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "nodal_offices_level_check" CHECK ("level" IN ('DISTRICT', 'STATE')),
  -- A district office names its district; a state office does not.
  CONSTRAINT "nodal_offices_district_check" CHECK (("level" = 'DISTRICT') = (btrim("district") <> ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS "nodal_offices_level_state_district_key"
  ON "nodal_offices"("level", "state", "district");

REVOKE ALL ON "nodal_offices" FROM app_user;
GRANT SELECT ON "nodal_offices" TO app_user;

DROP TRIGGER IF EXISTS "trigger_audit_nodal_offices" ON "nodal_offices";
DROP TRIGGER IF EXISTS "trigger_audit_nodal_offices_update" ON "nodal_offices";
CREATE TRIGGER "trigger_audit_nodal_offices"
  AFTER INSERT OR DELETE ON "nodal_offices"
  FOR EACH ROW EXECUTE FUNCTION process_audit_log_hash_chain();
CREATE TRIGGER "trigger_audit_nodal_offices_update"
  AFTER UPDATE ON "nodal_offices"
  FOR EACH ROW
  WHEN ((to_jsonb(OLD) - 'updated_at') IS DISTINCT FROM (to_jsonb(NEW) - 'updated_at'))
  EXECUTE FUNCTION process_audit_log_hash_chain();

-- 3. Synthetic backfill (same statements as scripts/demo/seed-demo.mjs).
UPDATE "institutions"
   SET "helpdesk_email" = 'helpdesk.' || lower(regexp_replace("code", '[^A-Za-z0-9]+', '-', 'g')) || '@example.org',
       "helpdesk_phone" = '+91 00000 ' || lpad((abs(hashtext("code")::bigint) % 100000)::text, 5, '0'),
       "helpdesk_hours" = 'Mon-Fri, 10:00-17:00',
       "updated_at" = now()
 WHERE "helpdesk_email" IS NULL;

INSERT INTO "nodal_offices" ("level", "state", "district", "name", "helpdesk_email", "helpdesk_phone", "helpdesk_hours")
SELECT DISTINCT 'DISTRICT', i."state", i."district",
       'District Welfare Office, ' || i."district" || ' (synthetic)',
       'dwo.' || lower(regexp_replace(i."district", '[^A-Za-z0-9]+', '-', 'g')) || '@example.org',
       '+91 00000 ' || lpad((abs(hashtext('D:' || i."state" || ':' || i."district")::bigint) % 100000)::text, 5, '0'),
       'Mon-Sat, 10:00-17:00'
  FROM "institutions" i
ON CONFLICT ("level", "state", "district") DO NOTHING;

INSERT INTO "nodal_offices" ("level", "state", "district", "name", "helpdesk_email", "helpdesk_phone", "helpdesk_hours")
SELECT DISTINCT 'STATE', i."state", '',
       'State Tribal Welfare Department, ' || i."state" || ' (synthetic)',
       'scholarship.' || lower(regexp_replace(i."state", '[^A-Za-z0-9]+', '-', 'g')) || '@example.org',
       '+91 00000 ' || lpad((abs(hashtext('S:' || i."state")::bigint) % 100000)::text, 5, '0'),
       'Mon-Fri, 10:00-17:00'
  FROM "institutions" i
ON CONFLICT ("level", "state", "district") DO NOTHING;
