import type { RuleCheck, Verification } from './document-verification';

/**
 * The status an officer sees on a document (FINISH_LINE_AUDIT H5).
 *
 * extraction.review_status says only how confidently the OCR read the
 * fields. A document read with 90% confidence whose name does not match the
 * applicant is not "accepted": badging it "Auto-accepted" reads as "the
 * system accepted the wrong person's certificate". So:
 *
 * - OFFICER_CONFIRMED stays (a person decided);
 * - otherwise any failed rule check, or a mandatory value that could not be
 *   read, makes it NEEDS_REVIEW, with each reason (rule, field, the value
 *   read, the value expected);
 * - otherwise the OCR routing stands (AUTO_ACCEPTED / NEEDS_REVIEW);
 * - a photograph or signature row is VISUAL_CHECK: nothing to read.
 *
 * Display only: review_status in the database, the readiness decision and
 * the analytics' auto-accept rate are unchanged.
 */
export type ReviewBadgeStatus =
  'AUTO_ACCEPTED' | 'NEEDS_REVIEW' | 'OFFICER_CONFIRMED' | 'VISUAL_CHECK';

export interface ReviewBadgeReason {
  rule: string;
  field: string;
  status: RuleCheck['status'];
  extracted: string | number | null;
  expected: string | number | null;
  /** name_match: why (name-compare.ts). */
  reason?: RuleCheck['reason'];
}

export interface ReviewBadge {
  status: ReviewBadgeStatus | null;
  reasons: ReviewBadgeReason[];
}

function blocking(c: RuleCheck): boolean {
  return c.status === 'FAIL' || (c.mandatory && c.status === 'NOT_READ');
}

export function reviewBadge(
  reviewStatus: string | null | undefined,
  verification: Pick<Verification, 'checks'> | null | undefined,
  visualCheck = false,
): ReviewBadge {
  if (visualCheck) return { status: 'VISUAL_CHECK', reasons: [] };
  if (reviewStatus === 'OFFICER_CONFIRMED') return { status: 'OFFICER_CONFIRMED', reasons: [] };
  const reasons = (verification?.checks ?? []).filter(blocking).map((c) => ({
    rule: c.rule,
    field: c.field,
    status: c.status,
    extracted: c.extracted,
    expected: c.expected,
    ...(c.reason ? { reason: c.reason } : {}),
  }));
  if (reasons.length > 0) return { status: 'NEEDS_REVIEW', reasons };
  const status =
    reviewStatus === 'AUTO_ACCEPTED' || reviewStatus === 'NEEDS_REVIEW' ? reviewStatus : null;
  return { status, reasons: [] };
}
