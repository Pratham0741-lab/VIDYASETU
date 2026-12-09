-- UI redesign, Stage 0: a registry of institutions for the application form.
--
-- Until now an institution existed only as the code an applicant typed, and as an
-- institute officer's institution_code. The form now offers a dropdown filtered by
-- state and district (GET /institutions), and POST /applications refuses a code
-- that is not on the list.
--
-- Reference data only (no personal data), so there is no RLS. The API may only read
-- it: app_user gets SELECT and nothing else. Rows are written by migrations and by
-- the demo seed (as the database owner). Changes are audited like schemes: INSERT
-- and DELETE always, and UPDATE only when something other than updated_at changes.
--
-- An institution may have no active institute officer. An application for it is then
-- accepted and listed as an "Unassigned institution" (20261207090000).
--
-- Safe to run again (IF NOT EXISTS, triggers dropped first, backfill ON CONFLICT DO
-- NOTHING), and nothing here depends on a function: restoring a backup made before this
-- migration with pg_restore --clean leaves this table in place, and the migration is then
-- applied again on start (scripts/restore-demo.sh).

CREATE TABLE IF NOT EXISTS "institutions" (
  "id"         UUID         NOT NULL DEFAULT gen_random_uuid(),
  "code"       TEXT         NOT NULL,
  "name"       TEXT         NOT NULL,
  "state"      TEXT         NOT NULL,
  "district"   TEXT         NOT NULL,
  "is_active"  BOOLEAN      NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "institutions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "institutions_code_not_blank" CHECK (btrim("code") <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS "institutions_code_key" ON "institutions"("code");
CREATE INDEX IF NOT EXISTS "institutions_state_district_idx" ON "institutions"("state", "district");

REVOKE ALL ON "institutions" FROM app_user;
GRANT SELECT ON "institutions" TO app_user;

DROP TRIGGER IF EXISTS "trigger_audit_institutions" ON "institutions";
DROP TRIGGER IF EXISTS "trigger_audit_institutions_update" ON "institutions";
CREATE TRIGGER "trigger_audit_institutions"
  AFTER INSERT OR DELETE ON "institutions"
  FOR EACH ROW EXECUTE FUNCTION process_audit_log_hash_chain();
CREATE TRIGGER "trigger_audit_institutions_update"
  AFTER UPDATE ON "institutions"
  FOR EACH ROW
  WHEN ((to_jsonb(OLD) - 'updated_at') IS DISTINCT FROM (to_jsonb(NEW) - 'updated_at'))
  EXECUTE FUNCTION process_audit_log_hash_chain();

-- Backfill from the existing data: every institution an institute officer holds.
-- The officer row has no institution name. The demo names its officers
-- "Nodal Officer, <institution>", so that suffix is used when present, else the
-- code itself. The demo seed then writes the real names.
INSERT INTO "institutions" ("code", "name", "state", "district")
SELECT DISTINCT ON (o.institution_code)
       o.institution_code,
       CASE WHEN o.name LIKE 'Nodal Officer, %' THEN substr(o.name, length('Nodal Officer, ') + 1)
            ELSE o.institution_code END,
       vs_normalize_place(o.jurisdiction_state),
       vs_normalize_place(o.jurisdiction_district)
  FROM officers o
  JOIN roles r ON r.id = o.role_id
 WHERE r.name = 'INSTITUTE_NODAL_OFFICER'
   AND o.institution_code IS NOT NULL AND btrim(o.institution_code) <> ''
   AND o.jurisdiction_state IS NOT NULL AND o.jurisdiction_district IS NOT NULL
 ORDER BY o.institution_code, (o.name LIKE 'Nodal Officer, %') DESC, o.created_at
ON CONFLICT ("code") DO NOTHING;
