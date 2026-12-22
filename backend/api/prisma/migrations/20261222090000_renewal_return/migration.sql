-- An institute can send a renewal report back to the student.
--
-- PENDING -> RETURNED (institute, with a reason) -> PENDING (the student sends
-- the corrected report; same row, same year). The last return stays on the row
-- after the report is sent again, so the institute sees what it asked for;
-- every change is in the audit log as before (trigger_audit_renewals).
--
-- Additive: nullable columns, one more allowed status, and a CHECK every
-- existing row satisfies. Row-level security is unchanged.

ALTER TABLE "renewals"
  ADD COLUMN "returned_by_officer_id" UUID,
  ADD COLUMN "returned_at" TIMESTAMPTZ(6),
  ADD COLUMN "return_remarks" TEXT,
  ADD COLUMN "resubmitted_at" TIMESTAMPTZ(6);

ALTER TABLE "renewals" ADD CONSTRAINT "renewals_returned_by_officer_id_fkey"
  FOREIGN KEY ("returned_by_officer_id") REFERENCES "officers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "renewals" DROP CONSTRAINT "renewals_verification_status_check";
ALTER TABLE "renewals" ADD CONSTRAINT "renewals_verification_status_check"
  CHECK ("verification_status" IN ('PENDING', 'RETURNED', 'ENDORSED', 'APPROVED', 'DISCONTINUED'));

-- A return names the officer, the time and a reason of at least 10 characters.
ALTER TABLE "renewals" ADD CONSTRAINT "renewals_return_check" CHECK (
  "verification_status" <> 'RETURNED'
  OR ("returned_by_officer_id" IS NOT NULL AND "returned_at" IS NOT NULL
      AND length(btrim(coalesce("return_remarks", ''))) >= 10)
);
