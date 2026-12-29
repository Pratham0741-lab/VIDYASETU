import { isTenthRow, yearsAfterTenth } from './document-descriptions';
import { examYear, parseNumber } from './document-verification';

/**
 * Checks that need more than one document, or a document and the date of
 * birth: does the applicant's story hold together? Names are compared in
 * document-names.ts; each document is compared with the application in
 * document-verification.ts. Pure, unit-tested in document-cross-checks.spec.ts.
 *
 * A failed check sends the application to an officer. It never rejects or
 * holds anything. A check whose values were not read is left out: nothing is
 * claimed about it.
 */
export type CrossCheckCode = 'exam_years' | 'same_marksheet' | 'age_at_tenth';

export interface CrossCheck {
  code: CrossCheckCode;
  status: 'PASS' | 'FAIL';
  /** The documents compared, in the order of `values`. */
  slots: string[];
  /** The year read on each document (age_at_tenth: the year, then the age). */
  values: number[];
}

export interface CrossCheckDocument {
  slot: string;
  /** Only values read with confidence: a doubtful one is already with an officer. */
  fields: Readonly<Record<string, unknown>>;
}

/** Younger than this at the 10th class: a year was misread, or it is not the applicant's. */
export const MIN_AGE_AT_TENTH = 13;

function sameMarksheet(a: CrossCheckDocument, b: CrossCheckDocument): boolean {
  const roll = (d: CrossCheckDocument) => {
    const v = d.fields.roll_number;
    return (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
  };
  const percentage = (d: CrossCheckDocument) => parseNumber(d.fields.percentage);
  return (
    roll(a).length >= 4 &&
    roll(a) === roll(b) &&
    percentage(a) !== null &&
    percentage(a) === percentage(b)
  );
}

export function crossChecks(
  documents: readonly CrossCheckDocument[],
  dateOfBirth: Date | null,
): CrossCheck[] {
  const checks: CrossCheck[] = [];
  const tenth = documents.find((d) => isTenthRow(d.slot));
  if (!tenth) return checks;
  const tenthYear = examYear(tenth.fields.passing_year);

  for (const later of documents) {
    const gap = yearsAfterTenth(later.slot);
    if (gap === null) continue;
    const slots = [tenth.slot, later.slot];
    if (sameMarksheet(tenth, later)) {
      // One file in both rows: say that, not that its years are too close.
      checks.push({ code: 'same_marksheet', status: 'FAIL', slots, values: [] });
      continue;
    }
    const laterYear = examYear(later.fields.passing_year);
    if (tenthYear === null || laterYear === null) continue;
    checks.push({
      code: 'exam_years',
      status: laterYear - tenthYear >= gap ? 'PASS' : 'FAIL',
      slots,
      values: [tenthYear, laterYear],
    });
  }

  if (tenthYear !== null && dateOfBirth) {
    const age = tenthYear - dateOfBirth.getUTCFullYear();
    checks.push({
      code: 'age_at_tenth',
      status: age >= MIN_AGE_AT_TENTH ? 'PASS' : 'FAIL',
      slots: [tenth.slot],
      values: [tenthYear, age],
    });
  }
  return checks;
}
