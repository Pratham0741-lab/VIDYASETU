-- ============================================================================
-- Migration: 20261208100000_application_withdrawal
--
-- UI Stage 2: the applicant may withdraw their own application, with a
-- reason, before Ministry approval (src/workflow/vidyasetu-workflow.ts,
-- transition "withdraw" -> WITHDRAWN, final).
--
-- 1. status derived from current_stage: the CHECK from 20260926070000 gains
--    WITHDRAWN -> WITHDRAWN. Same mapping as STATUS_FOR_STAGE.
-- 2. A withdrawal carries the applicant's reason (>= 10 characters) in its
--    workflow_transitions.metadata, as decision_records carry an officer's
--    (20260928090000_decision_reasons). NOT VALID: no existing row is a
--    withdrawal, and old rows are not re-checked.
--
-- No RLS policy, audit trigger or function changes: the applicant already
-- updates their own application row under the existing policy (resubmit).
-- Idempotent, so a restored older backup is upgraded in place.
-- ============================================================================

ALTER TABLE "applications" DROP CONSTRAINT IF EXISTS "applications_status_derived_from_stage_check";
ALTER TABLE "applications" ADD CONSTRAINT "applications_status_derived_from_stage_check"
  CHECK ("status" IS NOT DISTINCT FROM (CASE "current_stage"
    WHEN 'SUBMITTED' THEN 'PENDING'
    WHEN 'INO_VERIFIED' THEN 'UNDER_REVIEW'
    WHEN 'DNO_VERIFIED' THEN 'UNDER_REVIEW'
    WHEN 'SNO_VERIFIED' THEN 'UNDER_REVIEW'
    WHEN 'MINISTRY_APPROVED' THEN 'APPROVED'
    WHEN 'DEFECTIVE' THEN 'DEFECTIVE'
    WHEN 'REJECTED' THEN 'REJECTED'
    WHEN 'DISBURSED' THEN 'DISBURSED'
    WHEN 'WITHDRAWN' THEN 'WITHDRAWN'
  END));

ALTER TABLE "workflow_transitions" DROP CONSTRAINT IF EXISTS "workflow_transitions_withdrawal_reason_check";
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_withdrawal_reason_check"
  CHECK (
    "to_stage" IS DISTINCT FROM 'WITHDRAWN'
    OR length(btrim(coalesce("metadata" ->> 'reason', ''))) >= 10
  ) NOT VALID;
