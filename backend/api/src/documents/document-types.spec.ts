import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deriveFormSchema, isUploadSlot } from '../schemes/form-schema';
import {
  canonicalTypeForSlot,
  CANONICAL_DOCUMENT_TYPES,
  checklistRowFor,
  isOptionalSlot,
  isVisualCheckSlot,
  SLOT_DOCUMENT_TYPE,
} from './document-types';
import { consistencyStatus, routeByConfidence } from './review-routing';

type SeedVersion = { scheme_code: string; effective_to: string | null; config: unknown };
const SEED: SeedVersion[] = JSON.parse(
  readFileSync(join(__dirname, '../../prisma/scheme_versions_seed_v2.json'), 'utf8'),
) as SeedVersion[];

describe('checklist slot -> canonical document type', () => {
  it('every active checklist lists each document once (no rule key next to its own label)', () => {
    for (const v of SEED.filter((x) => x.effective_to === null)) {
      const required = deriveFormSchema(v.config).documents.checklist.filter(
        (s) => !isOptionalSlot(s),
      );
      for (const key of ['income_certificate', 'caste_certificate', 'ugc_net_scorecard']) {
        const row = checklistRowFor(key, required);
        // Either the key is the row itself, or a guideline label of the same document is.
        if (row !== null && row !== key) expect(required).not.toContain(key);
      }
    }
  });

  it('a file uploaded to a retired row shows in the row of the same document', () => {
    const checklist = [
      'Family Income Certificate',
      'PVTG certificate issued by competent authority (if applicable)',
      'ST certificate issued by competent authority',
      'UGC-NET (JRF) or Joint CSIR-UGC NET qualifying scorecard',
    ];
    expect(checklistRowFor('Family Income Certificate', checklist)).toBe(
      'Family Income Certificate',
    );
    expect(checklistRowFor('income_certificate', checklist)).toBe('Family Income Certificate');
    // A required row of the type first, not the optional PVTG row.
    expect(checklistRowFor('caste_certificate', checklist)).toBe(
      'ST certificate issued by competent authority',
    );
    expect(checklistRowFor('ugc_net_scorecard', checklist)).toBe(
      'UGC-NET (JRF) or Joint CSIR-UGC NET qualifying scorecard',
    );
    expect(checklistRowFor('research_progress_report', checklist)).toBeNull();
    expect(checklistRowFor('Something else entirely', checklist)).toBeNull();
  });

  it('covers every slot of every active seeded version (Phase 3 derivation)', () => {
    const slots = new Set(
      SEED.filter((v) => v.effective_to === null).flatMap(
        (v) => deriveFormSchema(v.config).documents.checklist,
      ),
    );
    const missing = [...slots].filter(
      (s) => !Object.prototype.hasOwnProperty.call(SLOT_DOCUMENT_TYPE, s),
    );
    expect(missing).toEqual([]);
  });

  it('no checklist asks for an Aadhaar upload (identity is Aadhaar authentication)', () => {
    const slots = SEED.flatMap((v) => deriveFormSchema(v.config).documents.checklist);
    expect(slots.filter((s) => /aadha?ar (number|card)/i.test(s))).toEqual([]);
    // The bank passbook slot that only mentions an Aadhaar-linked account stays.
    expect(slots).toContain('Scanned copy of the bank passbook (Aadhaar linked)');
    expect(isUploadSlot('Aadhar Number')).toBe(false);
    expect(isUploadSlot('Aadhaar Number / Card')).toBe(false);
    expect(isOptionalSlot('Disability certificate (if applicable)')).toBe(true);
    expect(isOptionalSlot('Family Income Certificate')).toBe(false);
  });

  it('maps only to canonical types (or explicit null)', () => {
    for (const t of Object.values(SLOT_DOCUMENT_TYPE)) {
      if (t !== null) expect(CANONICAL_DOCUMENT_TYPES).toContain(t);
    }
    expect(canonicalTypeForSlot('Family Income Certificate')).toBe('INCOME_CERTIFICATE');
    expect(canonicalTypeForSlot('Domicile certificate')).toBe('DOMICILE_CERTIFICATE');
    expect(canonicalTypeForSlot('Scanned copy of the passport size photograph')).toBeNull();
    expect(isVisualCheckSlot('Scanned copy of the passport size photograph')).toBe(true);
    expect(isVisualCheckSlot('Latest coloured passport size photograph')).toBe(true);
    expect(isVisualCheckSlot('Specimen signature of the applicant')).toBe(true);
    expect(isVisualCheckSlot('Family Income Certificate')).toBe(false);
    expect(canonicalTypeForSlot('constructor')).toBeNull();
    expect(canonicalTypeForSlot('never seen before')).toBeNull();
  });

  it('routing compares the classifier output with the slot canonical type', () => {
    const conf = { applicant_name: 0.95 };
    const ok = routeByConfidence(
      conf,
      0.85,
      { type: 'INCOME_CERTIFICATE', confidence: 0.92 },
      'INCOME_CERTIFICATE',
    );
    expect(ok.review_status).toBe('AUTO_ACCEPTED');
    const slotText = routeByConfidence(
      conf,
      0.85,
      { type: 'INCOME_CERTIFICATE', confidence: 0.92 },
      'MARKSHEET',
    );
    expect(slotText.reasons).toEqual(['classified document type differs from the uploaded slot']);
    const unmapped = routeByConfidence(conf, 0.85, { type: 'MARKSHEET', confidence: 0.99 }, null);
    expect(unmapped.review_status).toBe('NEEDS_REVIEW');
    expect(unmapped.reasons[0]).toContain('no canonical document type');
  });

  it('a consistency result with no checks is UNCERTAIN, never CONSISTENT', () => {
    expect(consistencyStatus({}, {}, 0.8)).toBe('UNCERTAIN');
  });
});
