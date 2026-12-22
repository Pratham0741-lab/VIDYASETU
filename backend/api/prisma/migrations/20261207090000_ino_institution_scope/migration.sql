-- =============================================================================
-- Institute officers see their own institution only (Step 3b)
-- =============================================================================
-- Until now every officer RLS policy repeated the same jurisdiction rule inline
-- (23 policies), and an institute nodal officer (INO), provisioned with a state,
-- a district AND an institution_code, was limited by the district only: the INO
-- of one institute saw every application of every institute in its district.
--
-- This migration:
--   1. adds ONE function, officer_sees_application(), that states the rule once;
--   2. recreates the 23 policies to call it, each with the same name, command,
--      roles and every other condition it had (applicant branches, the SYSTEM
--      branch of fraud_flags, the reviewer role list, changed_by = actor);
--   3. adds applications.unassigned_institution_at and
--      institution_reviewer_available() for the state officer's
--      "Unassigned institution" list (an institution with no active INO).
--
-- The rule, for the officer whose account is app.actor_id (active only):
--   national   (jurisdiction_state NULL)                   -> every row
--   state      (jurisdiction_district NULL)                -> rows of that state
--   district   (state + district)                          -> rows of that district,
--                and, for an INSTITUTE_NODAL_OFFICER only, of its institution_code
--   assigned   (the row's application is assigned to this officer) -> that row
-- Only the INO condition is new; the other branches are the existing ones,
-- unchanged. Proof: scripts/proofs/p3b/rls-visibility.mjs evaluates every
-- policy for every demo officer before and after (non-INO rows identical).
--
-- A row's institution, per policy group:
--   application rows (applications and the 12 tables reached through one):
--     the application's institution_code;
--   applicant rows (applicants, applicant_profile_changes, correction_requests):
--     the institutions of the applicant's applications;
--   document_access_log, fraud_flags: the application's (fraud_flags also its
--     own institution_code, for institution-level flags);
--   authorization_denials: none recorded, so an INO sees none at district level
--     (INOs cannot read denials through the api either).
--
-- SECURITY DEFINER: for applicant rows the function looks at the applicant's
-- applications; done under the caller's RLS that would recurse (applications'
-- policy reads applicants). It returns one boolean about the current actor only.
-- =============================================================================

CREATE OR REPLACE FUNCTION officer_sees_application(
  p_state          TEXT,
  p_district       TEXT,
  p_application_id UUID DEFAULT NULL,
  p_applicant_id   UUID DEFAULT NULL,
  p_institution    TEXT DEFAULT NULL,
  p_assigned       UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM officers o
      JOIN roles r ON r.id = o.role_id
     WHERE o.user_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
       AND o.is_active = true
       AND (   o.jurisdiction_state IS NULL
            OR (o.jurisdiction_district IS NULL AND p_state = o.jurisdiction_state)
            OR (p_state = o.jurisdiction_state AND p_district = o.jurisdiction_district
                AND (   r.name <> 'INSTITUTE_NODAL_OFFICER'
                     OR o.institution_code = p_institution
                     OR EXISTS (SELECT 1 FROM applications x
                                 WHERE x.institution_code = o.institution_code
                                   AND (x.id = p_application_id OR x.applicant_id = p_applicant_id))))
            OR p_assigned = o.id))
$$;

COMMENT ON FUNCTION officer_sees_application(TEXT, TEXT, UUID, UUID, TEXT, UUID) IS
  'Officer RLS rule (Step 3b): national / state / district scope, an institute officer limited to its institution_code, or the assigned officer. Used by every officer policy.';

REVOKE ALL ON FUNCTION officer_sees_application(TEXT, TEXT, UUID, UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION officer_sees_application(TEXT, TEXT, UUID, UUID, TEXT, UUID) TO app_user;

-- ------------------------------------------------- applications (direct)
DROP POLICY IF EXISTS officer_jurisdiction_applications_policy ON applications;
CREATE POLICY officer_jurisdiction_applications_policy ON applications
  USING (
    officer_sees_application(applications.jurisdiction_state, applications.jurisdiction_district,
                             p_institution => applications.institution_code,
                             p_assigned => applications.assigned_officer_id)
    OR EXISTS (SELECT 1 FROM applicants a
                WHERE a.user_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
                  AND applications.applicant_id = a.id));

-- ------------------------------------------------- rows reached through an application
-- Same shape for each: the officer branch through the application row (read
-- under its own RLS, as before), or the applicant's own application.
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT * FROM (VALUES
      ('decision_records',       'officer_jurisdiction_decision_records_policy',       'application_id',        'ALL'),
      ('deficiencies',           'officer_jurisdiction_deficiencies_policy',           'application_id',        'ALL'),
      ('deficiency_items',       'officer_jurisdiction_deficiency_items_policy',       'application_id',        'ALL'),
      ('disbursements',          'officer_jurisdiction_disbursements_policy',          'application_id',        'ALL'),
      ('documents',              'officer_jurisdiction_documents_policy',              'application_id',        'ALL'),
      ('grievances',             'officer_jurisdiction_grievances_policy',             'application_id',        'ALL'),
      ('renewals',               'officer_jurisdiction_renewals_policy',               'parent_application_id', 'ALL'),
      ('sanction_orders',        'officer_jurisdiction_sanction_orders_policy',        'application_id',        'ALL'),
      ('scores',                 'officer_jurisdiction_scores_policy',                 'application_id',        'ALL'),
      ('selection_list_entries', 'jurisdiction_selection_list_entries_policy',         'application_id',        'ALL'),
      ('selections',             'officer_jurisdiction_selections_policy',             'application_id',        'ALL'),
      ('sla_breaches',           'jurisdiction_sla_breaches_policy',                   'application_id',        'SELECT')
    ) AS v(tbl, pol, col, cmd)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t.pol, t.tbl);
    EXECUTE format($p$
      CREATE POLICY %1$I ON %2$I FOR %4$s
        USING (
          EXISTS (SELECT 1 FROM applications app
                   WHERE app.id = %2$I.%3$I
                     AND officer_sees_application(app.jurisdiction_state, app.jurisdiction_district,
                                                  p_institution => app.institution_code,
                                                  p_assigned => app.assigned_officer_id))
          OR EXISTS (SELECT 1 FROM applications app
                       JOIN applicants a ON a.user_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
                      WHERE app.id = %2$I.%3$I AND app.applicant_id = a.id))
    $p$, t.pol, t.tbl, t.col, t.cmd);
  END LOOP;
END $$;

-- ------------------------------------------------- rows carrying their own jurisdiction
DROP POLICY IF EXISTS officer_jurisdiction_fraud_flags_select_policy ON fraud_flags;
CREATE POLICY officer_jurisdiction_fraud_flags_select_policy ON fraud_flags FOR SELECT
  USING (
    (NULLIF(current_setting('app.actor_role', true), '') = 'SYSTEM'
       AND NULLIF(current_setting('app.actor_id', true), '') IS NULL)
    OR officer_sees_application(fraud_flags.jurisdiction_state, fraud_flags.jurisdiction_district,
                                p_application_id => fraud_flags.application_id,
                                p_institution => fraud_flags.institution_code));

DROP POLICY IF EXISTS officer_jurisdiction_fraud_flags_update_policy ON fraud_flags;
CREATE POLICY officer_jurisdiction_fraud_flags_update_policy ON fraud_flags FOR UPDATE
  USING (
    officer_sees_application(fraud_flags.jurisdiction_state, fraud_flags.jurisdiction_district,
                             p_application_id => fraud_flags.application_id,
                             p_institution => fraud_flags.institution_code));

DROP POLICY IF EXISTS officer_jurisdiction_document_access_log_read ON document_access_log;
CREATE POLICY officer_jurisdiction_document_access_log_read ON document_access_log FOR SELECT
  USING (
    officer_sees_application(document_access_log.jurisdiction_state, document_access_log.jurisdiction_district,
                             p_application_id => document_access_log.application_id));

DROP POLICY IF EXISTS officer_jurisdiction_authorization_denials_policy ON authorization_denials;
CREATE POLICY officer_jurisdiction_authorization_denials_policy ON authorization_denials FOR SELECT
  USING (
    officer_sees_application(authorization_denials.jurisdiction_state, authorization_denials.jurisdiction_district));

DROP POLICY IF EXISTS officer_correction_requests_read ON correction_requests;
CREATE POLICY officer_correction_requests_read ON correction_requests FOR SELECT
  USING (
    officer_sees_application(correction_requests.jurisdiction_state, correction_requests.jurisdiction_district,
                             p_applicant_id => correction_requests.applicant_id));

DROP POLICY IF EXISTS officer_correction_requests_decide ON correction_requests;
CREATE POLICY officer_correction_requests_decide ON correction_requests FOR UPDATE
  USING (
    officer_sees_application(correction_requests.jurisdiction_state, correction_requests.jurisdiction_district,
                             p_applicant_id => correction_requests.applicant_id))
  WITH CHECK (
    officer_sees_application(correction_requests.jurisdiction_state, correction_requests.jurisdiction_district,
                             p_applicant_id => correction_requests.applicant_id));

-- ------------------------------------------------- applicant rows (domicile)
DROP POLICY IF EXISTS officer_applicants_read ON applicants;
CREATE POLICY officer_applicants_read ON applicants FOR SELECT
  USING (
    officer_sees_application(applicants.domicile_state, applicants.domicile_district,
                             p_applicant_id => applicants.id));

DROP POLICY IF EXISTS reviewer_applicants_update ON applicants;
CREATE POLICY reviewer_applicants_update ON applicants FOR UPDATE
  USING (
    officer_sees_application(applicants.domicile_state, applicants.domicile_district,
                             p_applicant_id => applicants.id)
    AND EXISTS (SELECT 1 FROM officers o JOIN roles r ON r.id = o.role_id
                 WHERE o.user_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
                   AND o.is_active = true
                   AND r.name = ANY (ARRAY['INSTITUTE_NODAL_OFFICER', 'DISTRICT_NODAL_OFFICER',
                                           'STATE_NODAL_OFFICER', 'MINISTRY_OFFICER'])))
  WITH CHECK (
    officer_sees_application(applicants.domicile_state, applicants.domicile_district,
                             p_applicant_id => applicants.id)
    AND EXISTS (SELECT 1 FROM officers o JOIN roles r ON r.id = o.role_id
                 WHERE o.user_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
                   AND o.is_active = true
                   AND r.name = ANY (ARRAY['INSTITUTE_NODAL_OFFICER', 'DISTRICT_NODAL_OFFICER',
                                           'STATE_NODAL_OFFICER', 'MINISTRY_OFFICER'])));

DROP POLICY IF EXISTS officer_applicant_profile_changes_policy ON applicant_profile_changes;
CREATE POLICY officer_applicant_profile_changes_policy ON applicant_profile_changes FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM applicants a
             WHERE a.id = applicant_profile_changes.applicant_id
               AND officer_sees_application(a.domicile_state, a.domicile_district, p_applicant_id => a.id)));

DROP POLICY IF EXISTS officer_applicant_profile_changes_insert ON applicant_profile_changes;
CREATE POLICY officer_applicant_profile_changes_insert ON applicant_profile_changes FOR INSERT
  WITH CHECK (
    changed_by_account_id = (NULLIF(current_setting('app.actor_id', true), ''))::uuid
    AND EXISTS (SELECT 1 FROM applicants a
                 WHERE a.id = applicant_profile_changes.applicant_id
                   AND officer_sees_application(a.domicile_state, a.domicile_district, p_applicant_id => a.id)));

-- ------------------------------------------------- unassigned institutions
-- An application whose institution has no active INO is reviewed by nobody at the
-- institute level. Same pattern as unassigned districts (20261206120000): accepted,
-- kept at its stage, recorded on the row (audit chain), listed for the state officer.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS unassigned_institution_at TIMESTAMPTZ(6);
COMMENT ON COLUMN applications.unassigned_institution_at IS
  'Set when the application was created for an institution with no active institute nodal officer (an unassigned institution).';

CREATE OR REPLACE FUNCTION institution_reviewer_available(p_state TEXT, p_district TEXT, p_institution TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM officers o
      JOIN roles r ON r.id = o.role_id
      JOIN accounts u ON u.id = o.user_id
     WHERE r.name = 'INSTITUTE_NODAL_OFFICER'
       AND o.is_active AND u.is_active
       AND o.jurisdiction_state = vs_normalize_place(p_state)
       AND o.jurisdiction_district = vs_normalize_place(p_district)
       AND o.institution_code = p_institution)
$$;

REVOKE ALL ON FUNCTION institution_reviewer_available(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION institution_reviewer_available(TEXT, TEXT, TEXT) TO app_user;
