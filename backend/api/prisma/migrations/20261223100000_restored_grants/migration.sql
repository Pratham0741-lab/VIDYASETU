-- ============================================================================
-- Migration: 20261223100000_restored_grants  (KNOWN_LIMITATIONS M64)
--
-- Puts app_user's privileges back to what the earlier migrations gave it.
--
-- restore-demo recreated every table while the default privileges were in
-- force. pg_dump records only what was granted, not what was revoked, so
-- app_user got INSERT and UPDATE back on every restored table, audit_logs
-- included. The restore scripts now prevent this; this migration corrects a
-- database that was already restored, and one restored from an older backup.
--
-- On a database that was never restored it changes no table's privileges. The
-- one exception is the view at the end.
-- No row, policy, trigger or function changes.
-- ============================================================================

-- Prisma's bookkeeping: no access (20260926030000).
REVOKE ALL ON "_prisma_migrations" FROM app_user;

-- Read-only: written by the owner, or by the owner's functions and triggers.
REVOKE INSERT, UPDATE ON
  "audit_logs",
  "audit_chain_head",
  "authorization_denials",
  "authorization_denial_chain_head",
  "institutions",
  "nodal_offices",
  "retention_runs",
  "sla_breaches",
  "test_fixtures"
FROM app_user;

-- Insert-only records: added, never changed.
REVOKE UPDATE ON
  "aadhaar_authentications",
  "applicant_profile_changes",
  "consent_records",
  "correction_decisions",
  "document_access_log",
  "erasure_requests",
  "fraud_flags",
  "selection_committee_decisions"
FROM app_user;

-- Revoking UPDATE on a table also removes its column grants. An officer's
-- review of a fraud flag needs these (20260928030000).
GRANT UPDATE ("status", "reviewed_by_officer_id", "reviewed_at", "review_notes", "updated_at")
  ON "fraud_flags" TO app_user;

-- A read-only view. Its migration (20261004090000) granted SELECT, but the
-- default privileges had already added INSERT and UPDATE.
REVOKE INSERT, UPDATE ON "application_history" FROM app_user;
