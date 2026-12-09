/**
 * Checklist slot -> the ml service's canonical document type.
 *
 * Checklist slots are the free text of each scheme version's
 * required_documents and doc_refs (Phase 3's derivation). The ml service
 * classifies into, and extracts by, a fixed set of canonical types - the
 * same list as documents.document_type in the Prisma schema. The api must
 * therefore (a) send a canonical type as `document_type`, never slot text
 * (the ml service rejects unknown types), and (b) compare the classifier's
 * canonical output with the slot's canonical type, not with slot text.
 * (Phase 7 compared raw slot text; only the mock, which echoed the slot,
 * made that pass.)
 *
 * Explicit table over every slot in the seeded active versions
 * (document-types.spec.ts fails if a seeded slot is missing). null = no
 * canonical type covers the slot unambiguously: extraction runs without a
 * document_type (the ml service auto-classifies) and classification cannot
 * confirm the slot, so the document is routed to review.
 */
export const CANONICAL_DOCUMENT_TYPES = [
  'CASTE_CERTIFICATE',
  'INCOME_CERTIFICATE',
  'MARKSHEET',
  'FEE_RECEIPT',
  'BANK_PASSBOOK',
  'BONAFIDE',
  'DISABILITY_CERT',
  'OFFER_LETTER',
  // Read by the api's mock OCR (ML_MODE=mock) and verified by rules here; the
  // ml service has no classifier or extractor for them yet (ML_SERVICE_TYPES).
  'DOMICILE_CERTIFICATE',
  'NET_SCORECARD',
  'RESEARCH_PROGRESS_REPORT',
] as const;
export type CanonicalDocumentType = (typeof CANONICAL_DOCUMENT_TYPES)[number];

/**
 * The canonical types the ml service itself classifies and extracts
 * (ml/app/services/classify_service.py). For any other type the api sends no
 * document_type, so the ml service classifies the file on its own and the
 * document goes to an officer when it cannot confirm it (real OCR for
 * domicile certificates, NET scorecards and progress reports is not built).
 */
export const ML_SERVICE_TYPES: ReadonlySet<string> = new Set([
  'CASTE_CERTIFICATE',
  'INCOME_CERTIFICATE',
  'MARKSHEET',
  'FEE_RECEIPT',
  'BANK_PASSBOOK',
  'BONAFIDE',
  'DISABILITY_CERT',
  'OFFER_LETTER',
]);

export const SLOT_DOCUMENT_TYPE: Readonly<Record<string, CanonicalDocumentType | null>> = {
  // Income
  'Family Income Certificate': 'INCOME_CERTIFICATE',
  'Income Certificate for preceding FY (or Form-16 for salaried)': 'INCOME_CERTIFICATE',
  'Income Certificate for preceding financial year': 'INCOME_CERTIFICATE',
  income_certificate: 'INCOME_CERTIFICATE',
  // Caste / tribe
  'ST Certificate / PVTG Certificate': 'CASTE_CERTIFICATE',
  'ST certificate issued by competent authority': 'CASTE_CERTIFICATE',
  'ST certificate issued by competent authority of State': 'CASTE_CERTIFICATE',
  'ST certificate issued by competent authority of State/UT': 'CASTE_CERTIFICATE',
  'ST/PVTG certificate issued by competent authority': 'CASTE_CERTIFICATE',
  'PVTG certificate issued by competent authority (if applicable)': 'CASTE_CERTIFICATE',
  caste_certificate: 'CASTE_CERTIFICATE',
  // Marks
  'Graduation / Post-Graduation mark sheet with conversion formula': 'MARKSHEET',
  'Last qualified marks [percentage/Equivalent percentage in case of CGPA/OGPA etc.]': 'MARKSHEET',
  'Marksheet/Certificate of qualifying examination (12th for UG, Graduation for PG)': 'MARKSHEET',
  "Master's degree or 4-year Bachelor's degree with Research marksheet": 'MARKSHEET',
  '10th / Matriculation certificate in support of date of birth': 'MARKSHEET',
  '10th Certificate/Marksheet in support of Date of Birth': 'MARKSHEET',
  marksheet: 'MARKSHEET',
  // Institute
  'Bona fide Certificate issued from the Institute': 'BONAFIDE',
  bonafide_certificate: 'BONAFIDE',
  'Fee Receipt': 'FEE_RECEIPT',
  'Offer of admission in top 1,000 QS ranked foreign university': 'OFFER_LETTER',
  admission_offer_letter: 'OFFER_LETTER',
  // Bank / disability
  'Scanned copy of the bank passbook': 'BANK_PASSBOOK',
  'Disability certificate (if applicable)': 'DISABILITY_CERT',
  'Divyangjan certificate (if applicable)': 'DISABILITY_CERT',
  // Domicile, NET scorecard, progress report (mock OCR + rules; see ML_SERVICE_TYPES).
  'Domicile certificate': 'DOMICILE_CERTIFICATE',
  'UGC-NET (JRF) or Joint CSIR-UGC NET qualifying scorecard': 'NET_SCORECARD',
  ugc_net_scorecard: 'NET_SCORECARD',
  research_progress_report: 'RESEARCH_PROGRESS_REPORT',
  // Proof of enrolment issued by the university: read and checked as a bona fide.
  'Ph.D Admission/Joining certificate from recognized University/Institute': 'BONAFIDE',
  // Certificates of the examinations passed: read and checked as a marksheet.
  'Scanned copy of certificates, diploma, degree etc. in respect of all examinations passed':
    'MARKSHEET',
  // No unambiguous canonical type.
  'Scanned copy of the passport size photograph': null,
  'Self-certification for only one child in family and one-time assistance': null,
  dob_certificate: null,
  i20_or_cas_statement: null,
  institution_verification: null,
};

/**
 * Rule doc_refs with no canonical type, and the checklist rows (guideline
 * labels or other doc_refs) that are the same document. form-schema.ts drops
 * such a doc_ref when one of them is a required row already (one row per
 * document).
 * doc_refs with a canonical type are matched by type instead. Not listed
 * here (their own document): i20_or_cas_statement.
 */
export const DOC_REF_SERVED_BY: Readonly<Record<string, readonly string[]>> = {
  dob_certificate: [
    '10th / Matriculation certificate in support of date of birth',
    '10th Certificate/Marksheet in support of Date of Birth',
  ],
  institution_verification: [
    'Ph.D Admission/Joining certificate from recognized University/Institute',
    'Bona fide Certificate issued from the Institute',
    'bonafide_certificate',
  ],
};

/**
 * The checklist row a document belongs to, by the row it was uploaded to.
 * Normally that row itself. A row the checklist no longer lists (a rule key
 * such as `income_certificate`, retired when the checklist began listing each
 * document once) maps to the row of the same document: the same canonical
 * type (a required row first), else a DOC_REF_SERVED_BY row. null: no row.
 * Keeps files uploaded before that change visible, and lets an older client
 * (or an open deficiency item) still name the retired row.
 */
export function checklistRowFor(slot: string, checklist: readonly string[]): string | null {
  if (checklist.includes(slot)) return slot;
  const type = canonicalTypeForSlot(slot);
  if (type !== null) {
    const same = checklist.filter((s) => canonicalTypeForSlot(s) === type);
    const row = same.find((s) => !isOptionalSlot(s)) ?? same[0];
    if (row) return row;
  }
  return (DOC_REF_SERVED_BY[slot] ?? []).find((s) => checklist.includes(s)) ?? null;
}

/**
 * Rows an officer checks by eye: a photograph or a signature. There is
 * nothing to read, so OCR never decides them: never "could not read", never a
 * reason for the eligibility-review flag. The checklist row says "Visual
 * check" (document-readiness.ts, outcome VISUAL_CHECK).
 */
export function isVisualCheckSlot(slot: string): boolean {
  return /\b(photo|photograph|signature)\b/i.test(slot);
}

/**
 * A slot the applicant may leave empty: the guidelines' "(if applicable)"
 * items (the demo seed leaves these empty for the same reason).
 */
export function isOptionalSlot(slot: string): boolean {
  return /\(if applicable\)/i.test(slot);
}

/** The canonical type for a slot, or null (unmapped or unknown slot). */
export function canonicalTypeForSlot(slot: string): CanonicalDocumentType | null {
  return Object.prototype.hasOwnProperty.call(SLOT_DOCUMENT_TYPE, slot)
    ? SLOT_DOCUMENT_TYPE[slot]
    : null;
}

/** Classification confidence needed before an upload is moved to another row. */
export const RECLASSIFY_MIN_CONFIDENCE = 0.8;

/**
 * The checklist row an upload belongs in when its content is confidently a
 * different document type than the row it was uploaded to (a marksheet put
 * in the income row): the first other slot of that canonical type. null =
 * stays where it was (same type, not confident, or no such row).
 */
export function slotForClassified(
  uploadSlot: string,
  classified: { type: string | null; confidence: number | null },
  checklist: readonly string[],
): string | null {
  const type = classified.type;
  if (!type || (classified.confidence ?? 0) < RECLASSIFY_MIN_CONFIDENCE) return null;
  if (!(CANONICAL_DOCUMENT_TYPES as readonly string[]).includes(type)) return null;
  if (canonicalTypeForSlot(uploadSlot) === type) return null;
  return checklist.find((s) => s !== uploadSlot && canonicalTypeForSlot(s) === type) ?? null;
}
