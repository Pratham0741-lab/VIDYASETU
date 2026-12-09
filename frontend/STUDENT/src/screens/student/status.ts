import type { Stage } from "../../api/responses";
import type { MessageKey } from "../../i18n";
import type { StatusTone } from "../../shared";

/** Badge for an application's stage: tone plus a plain label (never colour alone). */
export const STAGE_BADGE: Record<Stage, { tone: StatusTone; key: MessageKey }> = {
  SUBMITTED: { tone: "blue", key: "apps.badge.submitted" },
  INO_VERIFIED: { tone: "amber", key: "apps.badge.institute" },
  DNO_VERIFIED: { tone: "amber", key: "apps.badge.district" },
  SNO_VERIFIED: { tone: "amber", key: "apps.badge.state" },
  MINISTRY_APPROVED: { tone: "green", key: "apps.badge.approved" },
  DEFECTIVE: { tone: "red", key: "apps.badge.returned" },
  REJECTED: { tone: "red", key: "apps.badge.rejected" },
  DISBURSED: { tone: "green", key: "apps.badge.paid" },
  WITHDRAWN: { tone: "grey", key: "apps.badge.withdrawn" },
};

/** One plain sentence: where the application is now. */
export const STAGE_SENTENCE: Record<Stage, MessageKey> = {
  SUBMITTED: "status.sentence.SUBMITTED",
  INO_VERIFIED: "status.sentence.INO_VERIFIED",
  DNO_VERIFIED: "status.sentence.DNO_VERIFIED",
  SNO_VERIFIED: "status.sentence.SNO_VERIFIED",
  MINISTRY_APPROVED: "status.sentence.MINISTRY_APPROVED",
  DEFECTIVE: "status.sentence.DEFECTIVE",
  REJECTED: "status.sentence.REJECTED",
  DISBURSED: "status.sentence.DISBURSED",
  WITHDRAWN: "status.sentence.WITHDRAWN",
};

/** The applicant may withdraw before Ministry approval (backend WITHDRAWABLE_STAGES). */
export const WITHDRAWABLE: ReadonlySet<Stage> = new Set(["SUBMITTED", "INO_VERIFIED", "DNO_VERIFIED", "SNO_VERIFIED", "DEFECTIVE"]);

export function stageBadge(stage: string): { tone: StatusTone; key: MessageKey } {
  return STAGE_BADGE[stage as Stage] ?? { tone: "grey", key: "apps.badge.unknown" };
}

/**
 * After Ministry approval the stage stays MINISTRY_APPROVED until payment, while
 * selection and sanction move on. Read the furthest step done from the track so
 * the badge and sentence match the timeline.
 */
export function progressStatus(stage: string, steps: ReadonlyArray<{ key: string; state: string }> | undefined): { tone: StatusTone; key: MessageKey; sentence: MessageKey } {
  if (stage === "MINISTRY_APPROVED" && steps) {
    const done = (k: string) => steps.some((s) => s.key === k && s.state === "done");
    if (done("SANCTIONED")) return { tone: "green", key: "apps.badge.sanctioned", sentence: "status.sentence.sanctioned" };
    if (done("SELECTED")) return { tone: "green", key: "apps.badge.selected", sentence: "status.sentence.selected" };
  }
  return { ...stageBadge(stage), sentence: STAGE_SENTENCE[stage as Stage] ?? "apps.badge.unknown" };
}
