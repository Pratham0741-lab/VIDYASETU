-- UI redesign, Stage 0: officer notifications follow the same scope as visibility.
-- An institute officer (INO) sees only its own institution's applications
-- (officer_sees_application, 20261207090000), so it must only be notified about
-- those. Every notification event now carries the application's institution_code;
-- the SLA sweep reads its rows through sla_record_breaches(), which therefore
-- also returns it (one column added at the end; nothing else changes).
-- The return type changes, so the function is dropped and recreated.
DROP FUNCTION IF EXISTS sla_record_breaches(TIMESTAMPTZ, UUID, UUID);

CREATE OR REPLACE FUNCTION sla_record_breaches(p_now TIMESTAMPTZ, p_run UUID, p_triggered_by UUID)
RETURNS TABLE (
  breach_id UUID,
  application_id UUID,
  application_no TEXT,
  applicant_id UUID,
  jurisdiction_state TEXT,
  jurisdiction_district TEXT,
  stage TEXT,
  stage_entered_at TIMESTAMPTZ,
  stage_due_at TIMESTAMPTZ,
  sla_days NUMERIC,
  detected_at TIMESTAMPTZ,
  newly_recorded BOOLEAN,
  institution_code TEXT
)
SET search_path = public, pg_temp
SECURITY DEFINER
AS $$
#variable_conflict use_column
BEGIN
  IF NULLIF(current_setting('app.actor_role', true), '') IS DISTINCT FROM 'SYSTEM'
     OR NULLIF(current_setting('app.actor_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'sla_record_breaches may only run as the SYSTEM actor (app.actor_role = SYSTEM, no app.actor_id)';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT a.id, a.application_no, a.applicant_id, a.jurisdiction_state, a.jurisdiction_district,
           a.current_stage, a.stage_entered_at, a.stage_due_at, a.institution_code
      FROM applications a
     WHERE a.stage_due_at IS NOT NULL AND a.stage_due_at < p_now
  ),
  ins AS (
    INSERT INTO sla_breaches AS b (application_id, stage, stage_entered_at, stage_due_at, sla_days,
                                   jurisdiction_state, jurisdiction_district, sweep_run_id,
                                   detected_at, triggered_by_account_id)
    SELECT d.id, d.current_stage, d.stage_entered_at, d.stage_due_at,
           round(extract(epoch FROM d.stage_due_at - d.stage_entered_at) / 86400, 3),
           d.jurisdiction_state, d.jurisdiction_district, p_run, p_now, p_triggered_by
      FROM due d
    ON CONFLICT ("application_id", "stage", "stage_entered_at") DO NOTHING
    RETURNING b.id, b.application_id, b.stage, b.stage_entered_at
  )
  SELECT coalesce(i.id, old.id), d.id, d.application_no, d.applicant_id, d.jurisdiction_state,
         d.jurisdiction_district, d.current_stage, d.stage_entered_at, d.stage_due_at,
         round(extract(epoch FROM d.stage_due_at - d.stage_entered_at) / 86400, 3),
         coalesce(old.detected_at, p_now), i.id IS NOT NULL, d.institution_code
    FROM due d
    LEFT JOIN ins i ON i.application_id = d.id AND i.stage = d.current_stage
                   AND i.stage_entered_at = d.stage_entered_at
    LEFT JOIN sla_breaches old ON old.application_id = d.id AND old.stage = d.current_stage
                              AND old.stage_entered_at = d.stage_entered_at
   ORDER BY d.stage_due_at, d.id;
END;
$$ LANGUAGE plpgsql;

REVOKE ALL ON FUNCTION sla_record_breaches(TIMESTAMPTZ, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sla_record_breaches(TIMESTAMPTZ, UUID, UUID) TO app_user;
