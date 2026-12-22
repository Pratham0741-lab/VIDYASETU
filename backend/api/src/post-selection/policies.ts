/**
 * Phase 9 policy data (concrete VIDYASETU values, kept out of the services).
 */

/**
 * Decision A: renewal exists only where the frozen version has a
 * machine-checkable (eligibility-type, in-grammar) tenure rule. Keyed on the
 * rule id, which must also exist in the application's frozen config.
 */
export const RENEWAL_TENURE_RULES: Readonly<Record<string, string>> = {
  NFST: 'fellowship_tenure_limit',
  NOS: 'overseas_tenure_limit',
};

/** Why each other scheme is refused (verified against the seeded configs). */
export const NOT_RENEWABLE_REASON: Readonly<Record<string, string>> = {
  PRE_MATRIC:
    "PRE_MATRIC's tenure rule (pre_matric_class_tenure) is outside the rules grammar and always evaluates to ERROR, so its tenure is not machine-checkable by this system.",
  POST_MATRIC:
    "POST_MATRIC's tenure rule (post_matric_course_tenure) is operational, not an eligibility gate, and depends on an input no record holds (enrolled_course_duration_years), so its tenure is not machine-checkable by this system.",
  TOP_CLASS:
    "TOP_CLASS's tenure rule (top_class_course_tenure) is operational, not an eligibility gate, and depends on an input no record holds (notified_course_duration_years), so its tenure is not machine-checkable by this system.",
};

/**
 * Grievance SLA per status, in days from entering it - the same shape as
 * Phase 4's STAGE_SLA_DAYS (a plain object + a due-at helper). Final
 * statuses have none. Policy defaults for this build, not from scheme data.
 */
export const GRIEVANCE_SLA_DAYS: Readonly<Record<string, number>> = {
  OPEN: 7,
  IN_PROGRESS: 21,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function grievanceDueAt(status: string, enteredAt: Date): Date | null {
  const days = GRIEVANCE_SLA_DAYS[status];
  return days === undefined ? null : new Date(enteredAt.getTime() + days * DAY_MS);
}

export function objectionWindowClosesAt(runCompletedAt: Date, days: number): Date {
  return new Date(runCompletedAt.getTime() + days * DAY_MS);
}

/**
 * When the objection window that applies to a selection closes (or closed).
 * A run with a selection list follows the list: the committee may have closed
 * its window early (Phase 13E). A run without one keeps N days after the run.
 */
export function effectiveWindowClosesAt(
  list: { window_closes_at: Date | null; window_closed_at: Date | null } | null,
  runCompletedAt: Date,
  days: number,
): Date {
  return (
    list?.window_closed_at ??
    list?.window_closes_at ??
    objectionWindowClosesAt(runCompletedAt, days)
  );
}

/** Statuses an instalment can be sent from: never sent, or refused by the bank. */
export const PAYABLE_STATUSES: readonly string[] = ['PENDING', 'FAILED'];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** An instalment may be sent from its scheduled date on (a date in India). */
export function instalmentIsDue(scheduledDate: Date, now: Date): boolean {
  const today = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  return scheduledDate.toISOString().slice(0, 10) <= today;
}

/** The academic year a date in India falls in; it starts in April ("2026-27"). */
export function academicYearAt(now: Date): string {
  const india = new Date(now.getTime() + IST_OFFSET_MS);
  const start = india.getUTCMonth() >= 3 ? india.getUTCFullYear() : india.getUTCFullYear() - 1;
  return yearLabel(start);
}

const yearLabel = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, '0')}`;

export type RenewalBlock =
  'DISCONTINUED' | 'IN_PROGRESS' | 'NOT_SANCTIONED' | 'YEAR_NOT_RECORDED' | 'YEAR_NOT_STARTED';

export interface NextRenewal {
  academic_year: string;
  academic_year_number: number | null;
  can_submit: boolean;
  blocked_reason: RenewalBlock | null;
}

/**
 * The renewal an applicant can send next: exactly one year after the last
 * approved one (else after the application's own year), as approval requires.
 * It opens when that academic year starts: approval schedules instalments from
 * the approval date, so an earlier one would pay the year ahead of time.
 * Advice for the screens; POST /applications/:id/renewals is unchanged.
 */
export function nextRenewal(
  app: { academic_year: string; course_year: number | null },
  renewals: ReadonlyArray<{
    verification_status: string;
    academic_year: string;
    year_advanced_to: number | null;
  }>,
  confirmed: boolean,
  now: Date,
): NextRenewal {
  const approved = renewals
    .filter((r) => r.verification_status === 'APPROVED')
    .sort((a, b) => (b.year_advanced_to ?? 0) - (a.year_advanced_to ?? 0))[0];
  const recorded = approved?.year_advanced_to ?? app.course_year;
  const start = Number((approved?.academic_year ?? app.academic_year).slice(0, 4)) + 1;
  const has = (...statuses: string[]) =>
    renewals.some((r) => statuses.includes(r.verification_status));
  const academic_year = yearLabel(start);
  const blocked_reason: RenewalBlock | null = has('DISCONTINUED')
    ? 'DISCONTINUED'
    : has('PENDING', 'RETURNED', 'ENDORSED')
      ? 'IN_PROGRESS'
      : !confirmed
        ? 'NOT_SANCTIONED'
        : recorded === null
          ? 'YEAR_NOT_RECORDED'
          : academic_year > academicYearAt(now)
            ? 'YEAR_NOT_STARTED'
            : null;
  return {
    academic_year,
    academic_year_number: recorded === null ? null : recorded + 1,
    can_submit: blocked_reason === null,
    blocked_reason,
  };
}
