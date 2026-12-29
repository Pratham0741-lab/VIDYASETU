import { addsWords, compareNames, type NameComparison } from './name-compare';

/**
 * Do the names on an application's documents belong to one person? The same
 * rules as the check of each document against the application
 * (name-compare.ts), so the two never disagree about a spelling or a script.
 * Pure, unit-tested in document-names.spec.ts.
 *
 * The applicant's name says which word is the own name; two names alone
 * cannot ("Verma Asha" / "Asha Rajesh Verma"). What this adds to the check of
 * each document: two documents that both fit "Asha Verma" may still conflict,
 * as "Asha Rajesh Verma" and "Asha Suresh Verma".
 */
export interface DocumentName {
  slot: string;
  name: string;
}

type PairVerdict = 'MATCH' | 'UNCLEAR' | 'MISMATCH';

export interface DocumentNames {
  /** MISMATCH: two people. UNCLEAR: an officer compares. */
  verdict: PairVerdict;
  /** The documents whose names an officer should compare; empty when all match. */
  slots: string[];
}

/** Where a document's holder is named, the canonical field first (holder_name: fixtures and DigiLocker). */
const NAME_FIELDS = [
  'applicant_name',
  'candidate_name',
  'student_name',
  'scholar_name',
  'account_holder_name',
  'name',
  'holder_name',
];

export function documentName(fields: Readonly<Record<string, unknown>>): string | null {
  for (const key of NAME_FIELDS) {
    const v = fields[key];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return null;
}

/** The own name is only an initial, misread or not there: "M. Bansode" may be Monika or her brother. */
const ownNameInDoubt = (c: NameComparison) =>
  c.reason === 'own_name_initial' || c.reason === 'own_name_spelling' || c.reason === 'one_word';

function comparePair(a: string, b: string, applicant: string): PairVerdict {
  const [fitA, fitB] = [compareNames(a, applicant), compareNames(b, applicant)];
  if (fitA.passes && fitB.passes && !(addsWords(a, applicant) && addsWords(b, applicant)))
    return 'MATCH';
  if (
    (fitA.passes && fitB.verdict === 'DIFFERENT') ||
    (fitB.passes && fitA.verdict === 'DIFFERENT')
  )
    return 'MISMATCH';
  if (ownNameInDoubt(fitA) !== ownNameInDoubt(fitB)) return 'UNCLEAR';
  // Either may be the fuller name, so each is read against the other.
  const direct = [compareNames(a, b), compareNames(b, a)];
  if (direct.some(ownNameInDoubt)) return 'UNCLEAR';
  if (direct.some((d) => d.passes)) return 'MATCH';
  return direct.every((d) => d.verdict === 'DIFFERENT') ? 'MISMATCH' : 'UNCLEAR';
}

/** null when fewer than two documents name anyone: nothing to compare. */
export function compareDocumentNames(
  documents: readonly DocumentName[],
  applicant: string,
): DocumentNames | null {
  if (documents.length < 2) return null;
  let verdict: PairVerdict = 'MATCH';
  const conflicts = documents.map(() => new Set<number>());
  documents.forEach((a, i) => {
    for (let j = i + 1; j < documents.length; j++) {
      const pair = comparePair(a.name, documents[j].name, applicant);
      if (pair === 'MATCH') continue;
      if (verdict !== 'MISMATCH') verdict = pair;
      conflicts[i].add(j);
      conflicts[j].add(i);
    }
  });

  // One odd document conflicts with all the others: name it, not the others.
  const shown = new Set<number>();
  const left = conflicts.map((c) => new Set(c));
  for (;;) {
    const most = Math.max(...left.map((c) => c.size));
    if (most === 0) break;
    const odd = left.findIndex((c) => c.size === most);
    shown.add(odd);
    // Two that conflict only with each other: neither is the odd one.
    if (most === 1) left[odd].forEach((other) => shown.add(other));
    left[odd].forEach((other) => left[other].delete(odd));
    left[odd].clear();
  }
  return { verdict, slots: documents.filter((_, i) => shown.has(i)).map((d) => d.slot) };
}

/** As the ml service reports a check: a verdict and how sure it is. */
const CERTAIN = 0.97;
const UNSURE = 0.5;

export function namesCheck(names: DocumentNames): { value: boolean; confidence: number } {
  return {
    value: names.verdict === 'MATCH',
    confidence: names.verdict === 'UNCLEAR' ? UNSURE : CERTAIN,
  };
}
