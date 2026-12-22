-- The date a student is given to correct a returned renewal report.
--
-- Set once, when the institute sends the report back (RENEWAL_RETURN_DAYS,
-- default 15). A missed date changes no status: the portals show the report as
-- overdue and it can still be sent.
--
-- Additive: one nullable column. Reports returned before this migration keep
-- no date, because their students were never told one. Row-level security and
-- the audit trigger are unchanged.

ALTER TABLE "renewals" ADD COLUMN "return_due_at" TIMESTAMPTZ(6);
