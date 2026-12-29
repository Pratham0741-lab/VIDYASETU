import type { CanonicalDocumentType } from './document-types';
import { canonicalTypeForSlot } from './document-types';
import type { NameComparison } from './name-compare';

/**
 * What each document is: whose name belongs on it, and for a marksheet which
 * examination it is for. The checks ask here instead of guessing, and the
 * portals word the rest (what it proves, who issues it: docAbout.<type>).
 * Pure, unit-tested in document-cross-checks.spec.ts.
 */
export interface DocumentDescription {
  type: CanonicalDocumentType;
  /** FAMILY: often issued to a parent, so a relative's name is no sign of a wrong file. */
  holder: 'STUDENT' | 'FAMILY';
}

const FAMILY_DOCUMENTS: ReadonlySet<CanonicalDocumentType> = new Set(['INCOME_CERTIFICATE']);

export function describeDocument(slot: string): DocumentDescription | null {
  const type = canonicalTypeForSlot(slot);
  return type && { type, holder: FAMILY_DOCUMENTS.has(type) ? 'FAMILY' : 'STUDENT' };
}

/** The name on a family document is a relative's: expected, though an officer still confirms it. */
export function isRelativesName(
  type: CanonicalDocumentType | null,
  comparison: Pick<NameComparison, 'reason'>,
): boolean {
  return (
    type !== null &&
    FAMILY_DOCUMENTS.has(type) &&
    (comparison.reason === 'parent_name' || comparison.reason === 'same_family')
  );
}

/** Is this marksheet row the 10th class one? */
export function isTenthRow(slot: string): boolean {
  return canonicalTypeForSlot(slot) === 'MARKSHEET' && /^10th\b/i.test(slot);
}

/**
 * The fewest years between the 10th class and the examination of a row that
 * names it: two for the 12th, three more for a degree. Null: the row does not say.
 */
const YEARS_AFTER_TENTH: Readonly<Record<string, number>> = {
  'Marksheet/Certificate of qualifying examination (12th for UG, Graduation for PG)': 2,
  'Graduation / Post-Graduation mark sheet with conversion formula': 5,
  "Master's degree or 4-year Bachelor's degree with Research marksheet": 5,
};

export function yearsAfterTenth(slot: string): number | null {
  return YEARS_AFTER_TENTH[slot] ?? null;
}
