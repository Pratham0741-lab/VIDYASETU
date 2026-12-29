import type { AttentionReason, SlotOutcome } from './document-readiness';

/**
 * The photo check's findings in one set of codes, and when to ask the
 * applicant for a better photo. Pure; unit-tested in photo-quality.spec.ts.
 */

/** The mock's names for findings the ml service reports under another code. */
const SAME_FINDING: Readonly<Record<string, string>> = {
  image_blurred: 'blurred',
  page_cropped: 'cut_off_edge',
};

/** "image_blurred: text edge sharpness 0.21 ..." -> "blurred". The portals word the codes. */
export function qualityCode(issue: string): string {
  const code = issue.split(':')[0].trim();
  return SAME_FINDING[code] ?? code;
}

export function qualityCodes(issues: readonly string[]): string[] {
  return [...new Set(issues.map(qualityCode))];
}

const SIDES: ReadonlySet<string> = new Set(['top', 'bottom', 'left', 'right']);

/** The page edges the photo check found cut off (ml's details.cut_sides), if it named any. */
export function cutSides(details: unknown): string[] {
  const sides = (details as { cut_sides?: unknown } | null | undefined)?.cut_sides;
  return Array.isArray(sides) ? sides.filter((s): s is string => SIDES.has(s as string)) : [];
}

/** Findings a new photo can put right (never a reason to refuse a file). */
const PHOTO_PROBLEMS: ReadonlySet<string> = new Set([
  'blurred',
  'low_resolution',
  'glare_detected',
  'underexposed',
  'cut_off_edge',
]);

/** Reasons that mean the scanner could not read the page well. */
const READING_PROBLEMS: ReadonlySet<AttentionReason['code']> = new Set([
  'not_read',
  'missing_fields',
  'low_confidence',
  'type_uncertain',
]);

const RECEIVED: ReadonlySet<SlotOutcome> = new Set([
  'RECEIVED_FLAGGED',
  'RECEIVED_REVIEW',
  'RECEIVED_MANUAL',
]);

export interface RetakeRequest {
  /** What is wrong with the photo; empty: nothing could be read and no cause was found. */
  issues: string[];
  /** The edges that look cut off, when known. */
  cut_sides: string[];
}

/**
 * Ask for a better photo? Only when the scanner could not read something AND
 * the photo has a problem that explains it. A finding alone is not enough: the
 * photo check marks about half of ordinary scans (mostly "edge cut off"), and
 * those that were read need no new photo. It is a request, never a condition:
 * the application goes on and an officer checks the document either way.
 */
export function retakeRequest(
  doc: {
    state: string;
    mime_type: string | null;
    quality: { issues: string[]; cut_sides: string[] } | null;
  } | null,
  result: { outcome: SlotOutcome; reasons: AttentionReason[] },
): RetakeRequest | null {
  // FAILED: the scanner was not available, which no new photo changes.
  if (!doc?.quality || doc.state === 'FAILED' || !RECEIVED.has(result.outcome)) return null;
  const codes = result.reasons.map((r) => r.code);
  if (!codes.some((c) => READING_PROBLEMS.has(c))) return null;
  const issues = doc.quality.issues.filter((i) => PHOTO_PROBLEMS.has(i));
  if (issues.length > 0) {
    return { issues, cut_sides: issues.includes('cut_off_edge') ? doc.quality.cut_sides : [] };
  }
  const photo = doc.mime_type?.startsWith('image/') ?? false;
  return photo && codes.includes('not_read') ? { issues: [], cut_sides: [] } : null;
}
