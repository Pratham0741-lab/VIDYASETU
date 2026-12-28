-- ============================================================================
-- Migration: 20261223090000_app_user_no_delete  (KNOWN_LIMITATIONS M64)
--
-- app_user, the api's runtime role, may no longer delete rows from any table.
-- Until now 20260926030000 granted it DELETE on every table and, through the
-- default privileges, on every new one. So the database did not prevent the
-- removal of decisions, sanction orders or payments.
--
-- Nothing in the api needs the privilege:
--   - no code path in src/ deletes or truncates;
--   - retention deletes through retention_apply(), and the audit and
--     projection triggers write through their own functions. Those are
--     SECURITY DEFINER and run with the owner's privileges;
--   - ON DELETE actions of foreign keys run as the table's owner.
--
-- No row, policy, trigger or function changes. SELECT, INSERT and UPDATE stay
-- as they were, table by table.
-- Runs as the migration owner, the role that made both grants.
-- ============================================================================

REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM app_user;

-- Tables created by later migrations.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE DELETE, TRUNCATE ON TABLES FROM app_user;
