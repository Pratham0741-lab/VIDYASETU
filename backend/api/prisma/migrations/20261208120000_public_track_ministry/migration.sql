-- UI Stage 2: the public track's "Ministry approved" step.
--
-- In the workflow an officer acts IN a stage (INO_VERIFIED is "with the
-- institute officer") and moves the application to the next one, and SNO's
-- verification moves it to MINISTRY_APPROVED (with the Ministry for
-- selection). The Ministry's own decision is the selection: its selection run
-- places the application (PROVISIONAL), and confirmation makes it final. So
-- the function also returns ministry_at: the first live selection
-- (PROVISIONAL or CONFIRMED) of the application. Nothing else changes: the
-- same columns otherwise, no personal data, SECURITY DEFINER, STABLE.
--
-- The return type changes, so the function is dropped and created again
-- (nothing depends on it). Idempotent.
DROP FUNCTION IF EXISTS application_public_track(TEXT);
CREATE OR REPLACE FUNCTION application_public_track(p_application_no TEXT)
RETURNS TABLE (
  application_no   TEXT,
  academic_year    TEXT,
  scheme_name      TEXT,
  current_stage    TEXT,
  submitted_at     TIMESTAMPTZ,
  stage_entered_at TIMESTAMPTZ,
  transitions      JSONB,
  ministry_at      TIMESTAMPTZ,
  selected_at      TIMESTAMPTZ,
  sanctioned_at    TIMESTAMPTZ,
  paid_at          TIMESTAMPTZ
)
SET search_path = public, pg_temp
SECURITY DEFINER
STABLE
AS $$
  SELECT a.application_no,
         a.academic_year,
         s0.name,
         a.current_stage,
         a.submitted_at,
         a.stage_entered_at,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('from', t.from_stage, 'to', t.to_stage, 'at', t.created_at)
                            ORDER BY t.created_at, t.id)
             FROM workflow_transitions t
            WHERE t.application_id = a.id
         ), '[]'::jsonb),
         (SELECT min(s.created_at) FROM selections s
           WHERE s.application_id = a.id AND s.selection_status IN ('PROVISIONAL', 'CONFIRMED')),
         (SELECT min(s.confirmed_at) FROM selections s
           WHERE s.application_id = a.id AND s.selection_status = 'CONFIRMED'),
         (SELECT min(so.generated_at) FROM sanction_orders so
           WHERE so.application_id = a.id),
         (SELECT min(d.disbursed_at) FROM disbursements d
           WHERE d.application_id = a.id AND d.status = 'SUCCESS')
    FROM applications a
    JOIN schemes s0 ON s0.id = a.scheme_id
   WHERE a.application_no = upper(btrim(p_application_no));
$$ LANGUAGE sql;

REVOKE ALL ON FUNCTION application_public_track(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION application_public_track(TEXT) TO app_user;
