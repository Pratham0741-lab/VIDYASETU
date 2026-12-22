-- =============================================================================
-- Place names: one spelling of every state and district (FINISH_LINE_AUDIT H2)
-- =============================================================================
-- Officer scope (RLS policies and applicationScopeFor) matches
-- applications.jurisdiction_state / jurisdiction_district to the officer's
-- with plain `=`. A district typed "gumla" or "Gumla " was a different
-- district from an officer's "Gumla": the application reached no institute or
-- district officer. The RLS policies are NOT changed; instead every stored
-- name gets one form, so `=` is right again:
--
--   vs_normalize_place(x) = initcap(regexp_replace(btrim(x), '\s+', ' ', 'g')),
--                           NULL for NULL or blank
--
-- the same rule as normalizePlaceName() in api/src/common/place-names.ts
-- (which also checks Jharkhand districts against the controlled list).
--
-- 1. the function;
-- 2. BEFORE INSERT/UPDATE triggers on the three tables that hold names typed
--    by a person (applicants, officers) or copied from them (applications),
--    so a write that bypasses the api cannot store a variant;
-- 3. a one-off data fix of existing rows in those tables and in the rows that
--    copied an application's jurisdiction (fraud_flags, sla_breaches,
--    notifications). Only rows whose value changes are touched; audited
--    tables record the change in the audit chain as usual.
--
-- Not touched: audit_logs and authorization_denials (append-only history).
-- Officers already signed in keep the jurisdiction in their access token until
-- it is refreshed (15 minutes at most).
-- =============================================================================

CREATE OR REPLACE FUNCTION vs_normalize_place(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT NULLIF(initcap(regexp_replace(btrim(p), '\s+', ' ', 'g')), '')
$$;

COMMENT ON FUNCTION vs_normalize_place(text) IS
  'Normalised state/district name: trimmed, inner whitespace collapsed, initcap; NULL for blank. Mirrors api/src/common/place-names.ts.';

-- ---------------------------------------------------------------- triggers
CREATE OR REPLACE FUNCTION vs_normalize_applicant_place()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.domicile_state := vs_normalize_place(NEW.domicile_state);
  NEW.domicile_district := vs_normalize_place(NEW.domicile_district);
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION vs_normalize_jurisdiction_place()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.jurisdiction_state := vs_normalize_place(NEW.jurisdiction_state);
  NEW.jurisdiction_district := vs_normalize_place(NEW.jurisdiction_district);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trigger_normalize_place ON applicants;
CREATE TRIGGER trigger_normalize_place
  BEFORE INSERT OR UPDATE OF domicile_state, domicile_district ON applicants
  FOR EACH ROW EXECUTE FUNCTION vs_normalize_applicant_place();

DROP TRIGGER IF EXISTS trigger_normalize_place ON officers;
CREATE TRIGGER trigger_normalize_place
  BEFORE INSERT OR UPDATE OF jurisdiction_state, jurisdiction_district ON officers
  FOR EACH ROW EXECUTE FUNCTION vs_normalize_jurisdiction_place();

DROP TRIGGER IF EXISTS trigger_normalize_place ON applications;
CREATE TRIGGER trigger_normalize_place
  BEFORE INSERT OR UPDATE OF jurisdiction_state, jurisdiction_district ON applications
  FOR EACH ROW EXECUTE FUNCTION vs_normalize_jurisdiction_place();

-- ---------------------------------------------------------------- data fix
UPDATE applicants
   SET domicile_state = vs_normalize_place(domicile_state),
       domicile_district = vs_normalize_place(domicile_district)
 WHERE domicile_state IS DISTINCT FROM vs_normalize_place(domicile_state)
    OR domicile_district IS DISTINCT FROM vs_normalize_place(domicile_district);

UPDATE officers
   SET jurisdiction_state = vs_normalize_place(jurisdiction_state),
       jurisdiction_district = vs_normalize_place(jurisdiction_district)
 WHERE jurisdiction_state IS DISTINCT FROM vs_normalize_place(jurisdiction_state)
    OR jurisdiction_district IS DISTINCT FROM vs_normalize_place(jurisdiction_district);

UPDATE applications
   SET jurisdiction_state = vs_normalize_place(jurisdiction_state),
       jurisdiction_district = vs_normalize_place(jurisdiction_district)
 WHERE jurisdiction_state IS DISTINCT FROM vs_normalize_place(jurisdiction_state)
    OR jurisdiction_district IS DISTINCT FROM vs_normalize_place(jurisdiction_district);

UPDATE fraud_flags
   SET jurisdiction_state = vs_normalize_place(jurisdiction_state),
       jurisdiction_district = vs_normalize_place(jurisdiction_district)
 WHERE jurisdiction_state IS DISTINCT FROM vs_normalize_place(jurisdiction_state)
    OR jurisdiction_district IS DISTINCT FROM vs_normalize_place(jurisdiction_district);

UPDATE sla_breaches
   SET jurisdiction_state = vs_normalize_place(jurisdiction_state),
       jurisdiction_district = vs_normalize_place(jurisdiction_district)
 WHERE jurisdiction_state IS DISTINCT FROM vs_normalize_place(jurisdiction_state)
    OR jurisdiction_district IS DISTINCT FROM vs_normalize_place(jurisdiction_district);

UPDATE notifications
   SET recipient_jurisdiction_state = vs_normalize_place(recipient_jurisdiction_state),
       recipient_jurisdiction_district = vs_normalize_place(recipient_jurisdiction_district)
 WHERE recipient_jurisdiction_state IS DISTINCT FROM vs_normalize_place(recipient_jurisdiction_state)
    OR recipient_jurisdiction_district IS DISTINCT FROM vs_normalize_place(recipient_jurisdiction_district);

-- ---------------------------------------------------------------- reviewers
-- An application is reviewed first by an institute officer, then a district
-- officer of its district (INO -> DNO -> SNO). A district with no such
-- officer provisioned is an "unassigned district": the application is still
-- accepted and keeps its stage, but nobody below the state can act on it.
-- ApplicationsService.create records it (applications.unassigned_district_at,
-- so the INSERT in the audit chain says so) and the state officer's queue
-- lists such applications live (WorkflowService.queue), so they are never
-- silently orphaned. The callers cannot read officers (RLS), so this answers
-- a yes/no only, as the owner; no officer data leaves the function.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS unassigned_district_at TIMESTAMPTZ(6);
COMMENT ON COLUMN applications.unassigned_district_at IS
  'Set when the application was created in a district with no active institute and district officer (an unassigned district).';

CREATE OR REPLACE FUNCTION district_reviewers_available(p_state TEXT, p_district TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
SECURITY DEFINER
AS $$
  SELECT bool_and(EXISTS (
           SELECT 1 FROM officers o
             JOIN roles r ON r.id = o.role_id
             JOIN accounts u ON u.id = o.user_id
            WHERE r.name = need.role
              AND u.is_active
              AND o.jurisdiction_state = vs_normalize_place(p_state)
              AND o.jurisdiction_district = vs_normalize_place(p_district)))
    FROM (VALUES ('INSTITUTE_NODAL_OFFICER'), ('DISTRICT_NODAL_OFFICER')) AS need(role)
$$;

REVOKE ALL ON FUNCTION district_reviewers_available(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION district_reviewers_available(TEXT, TEXT) TO app_user;
