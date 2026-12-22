-- UI redesign: public "track your application" (GET /api/v1/track/:application_no).
-- Additive: one function. No table, policy, trigger or existing function changes.
--
-- Anyone holding an application number may see how far it has got, as on
-- other scholarship portals. With no signed-in actor, row-level security on
-- applications returns nothing, so this SECURITY DEFINER function returns
-- exactly one application's progress and nothing else:
--   - the number, academic year, scheme name and current stage;
--   - the stage changes (from, to, when), as in the application_history view;
--   - when the selection was confirmed (final list), when the sanction order
--     was generated and when the first payment succeeded.
-- Never the applicant, institution, place, officers, remarks, reasons, scores,
-- amounts or fraud flags. Idempotent (CREATE OR REPLACE) so a restore of an
-- older backup can re-run it.
CREATE OR REPLACE FUNCTION application_public_track(p_application_no TEXT)
RETURNS TABLE (
  application_no   TEXT,
  academic_year    TEXT,
  scheme_name      TEXT,
  current_stage    TEXT,
  submitted_at     TIMESTAMPTZ,
  stage_entered_at TIMESTAMPTZ,
  transitions      JSONB,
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
