import { crossChecks } from './document-cross-checks';
import {
  describeDocument,
  isRelativesName,
  isTenthRow,
  yearsAfterTenth,
} from './document-descriptions';
import { readiness, slotResult, type DocumentViewLike } from './document-readiness';
import { SLOT_DOCUMENT_TYPE } from './document-types';
import { VerificationContext, verifyDocument } from './document-verification';

const TENTH = '10th / Matriculation certificate in support of date of birth';
const DEGREE = "Master's degree or 4-year Bachelor's degree with Research marksheet";
const INCOME = 'Family Income Certificate';
const born = new Date('2001-05-04T00:00:00.000Z');

const ctx: VerificationContext = {
  applicant_name: 'Asha Rajesh Verma',
  category: 'ST',
  entered_income: 180000,
  entered_percentage: null,
  entered_marks: null,
  institution_name: 'Koel Valley Degree College',
  institution_code: 'JH-GUM-01',
  academic_year: '2026-27',
  income_ceiling: 250000,
  min_percentage: null,
  income_validity_months: 12,
  bank_account: 'SBIN0001234:00087654321',
  disability_percentage: 45,
  now: new Date('2026-10-01T10:00:00.000Z'),
};
const rule = (v: ReturnType<typeof verifyDocument>, code: string) =>
  v!.checks.find((c) => c.rule === code);

describe('document descriptions', () => {
  it('only an income certificate is expected in a relative’s name', () => {
    expect(describeDocument(INCOME)).toEqual({ type: 'INCOME_CERTIFICATE', holder: 'FAMILY' });
    expect(describeDocument(TENTH)).toEqual({ type: 'MARKSHEET', holder: 'STUDENT' });
    expect(describeDocument('Scanned copy of the passport size photograph')).toBeNull();
    expect(isRelativesName('INCOME_CERTIFICATE', { reason: 'parent_name' })).toBe(true);
    expect(isRelativesName('INCOME_CERTIFICATE', { reason: 'other_person' })).toBe(false);
    expect(isRelativesName('CASTE_CERTIFICATE', { reason: 'parent_name' })).toBe(false);
  });

  it('every row with an expected gap after the 10th class is a known marksheet row', () => {
    const later = Object.keys(SLOT_DOCUMENT_TYPE).filter((s) => yearsAfterTenth(s) !== null);
    expect(later).toHaveLength(3);
    for (const s of later) {
      expect(SLOT_DOCUMENT_TYPE[s]).toBe('MARKSHEET');
      expect(isTenthRow(s)).toBe(false);
    }
    expect(isTenthRow('10th Certificate/Marksheet in support of Date of Birth')).toBe(true);
  });
});

describe('checks across documents', () => {
  const pair = (a: Record<string, unknown>, b: Record<string, unknown>, dob: Date | null = null) =>
    crossChecks(
      [
        { slot: DEGREE, fields: b },
        { slot: TENTH, fields: a },
      ],
      dob,
    );

  it('a degree at least five years after the 10th class', () => {
    expect(pair({ passing_year: 2017 }, { passing_year: '2024' })).toEqual([
      { code: 'exam_years', status: 'PASS', slots: [TENTH, DEGREE], values: [2017, 2024] },
    ]);
    expect(pair({ passing_year: 2020 }, { passing_year: 2023 })[0].status).toBe('FAIL');
  });

  it('one marksheet in both rows is named as that', () => {
    const same = { roll_number: 'AB-1234', percentage: 71.2, passing_year: 2017 };
    expect(pair(same, { ...same, roll_number: 'ab 1234' })).toEqual([
      { code: 'same_marksheet', status: 'FAIL', slots: [TENTH, DEGREE], values: [] },
    ]);
    // The same roll number with other marks is another examination.
    expect(pair(same, { ...same, percentage: 64, passing_year: 2024 })[0].code).toBe('exam_years');
  });

  it('the age at the 10th class', () => {
    const age = (year: number) => pair({ passing_year: year }, {}, born)[0];
    expect(age(2017)).toMatchObject({ code: 'age_at_tenth', status: 'PASS', values: [2017, 16] });
    expect(age(2011)).toMatchObject({ status: 'FAIL', values: [2011, 10] });
  });

  it('claims nothing about what was not read', () => {
    expect(pair({}, { passing_year: 2024 }, born)).toEqual([]);
    expect(pair({ passing_year: 'unclear' }, {}, born)).toEqual([]);
    expect(crossChecks([{ slot: DEGREE, fields: { passing_year: 2024 } }], born)).toEqual([]);
  });

  it('a failed check keeps the application from counting as verified, and holds nothing', () => {
    const state = (failed: boolean) =>
      readiness(
        [TENTH],
        { [TENTH]: { outcome: 'VERIFIED', reasons: [] } },
        { [TENTH]: '2026-09-30T10:00:00.000Z' },
        { status: 'CONSISTENT', checked_at: new Date('2026-09-30T10:00:01.000Z') },
        ctx.now,
        failed,
      );
    expect(state(false)).toMatchObject({ ready: true, verified: true });
    expect(state(true)).toMatchObject({ ready: true, verified: false });
  });
});

describe('new rules for single documents', () => {
  it('marks and percentage agree, within rounding', () => {
    const sheet = { candidate_name: 'Asha Verma', marks_obtained: 356, total_marks: 500 };
    const sum = (f: Record<string, unknown>) =>
      rule(verifyDocument('MARKSHEET', { ...sheet, ...f }, ctx), 'marks_add_up');
    expect(sum({ percentage: 71.2 })?.status).toBe('PASS');
    expect(sum({ percentage: 71 })?.status).toBe('PASS');
    expect(sum({ percentage: 81.2 })).toMatchObject({
      status: 'FAIL',
      extracted: 81.2,
      expected: 71.2,
    });
    expect(sum({ marks_obtained: 510, percentage: 71 })).toMatchObject({
      status: 'FAIL',
      reason: 'over_maximum',
    });
    expect(sum({ percentage: null })).toBeUndefined();
  });

  it('the examination was passed by the start of the scholarship year', () => {
    const year = (y: unknown) =>
      rule(
        verifyDocument('MARKSHEET', { percentage: 70, passing_year: y }, ctx),
        'exam_before_admission',
      )?.status;
    expect(year(2026)).toBe('PASS');
    expect(year(2027)).toBe('FAIL');
    expect(year(null)).toBeUndefined();
  });

  it('an income certificate in a relative’s name still goes to an officer, with its own reason', () => {
    const v = verifyDocument(
      'INCOME_CERTIFICATE',
      { family_income_annual: 180000, applicant_name: 'Rajesh Verma' },
      ctx,
    );
    expect(v?.result).toBe('FLAGGED');
    expect(rule(v, 'name_match')?.reason).toBe('family_member');
  });

  it('a passbook: the student’s name and the registered account, never shown in full', () => {
    const own = { account_holder_name: 'Asha Verma', bank_account: 'SBIN0001234:87654321' };
    const v = verifyDocument('BANK_PASSBOOK', own, ctx);
    expect(v).toMatchObject({ result: 'VERIFIED', partial: true });
    const other = verifyDocument('BANK_PASSBOOK', { ...own, bank_account: '87654399' }, ctx);
    expect(rule(other, 'account_match')).toMatchObject({
      status: 'FAIL',
      extracted: '****4399',
      expected: null,
    });
    expect(JSON.stringify([v, other])).not.toMatch(/8765432|876543/);
  });

  it('a fee receipt from another year', () => {
    const paid = (d: string) =>
      rule(verifyDocument('FEE_RECEIPT', { payment_date: d }, ctx), 'fee_paid_for_year');
    expect(paid('2026-07-10')).toMatchObject({ status: 'PASS', expected: '2026-27' });
    expect(paid('2024-07-10')).toMatchObject({ status: 'FAIL', reason: 'other_year' });
    expect(paid('2026-12-10')).toMatchObject({ status: 'FAIL', reason: 'future_date' });
  });

  it('a disability certificate with another percentage, only when one is on record', () => {
    const read = { applicant_name: 'Asha Verma', disability_percentage: 60 };
    expect(rule(verifyDocument('DISABILITY_CERT', read, ctx), 'disability_match')?.status).toBe(
      'FAIL',
    );
    const none = { ...ctx, disability_percentage: null };
    expect(rule(verifyDocument('DISABILITY_CERT', read, none), 'disability_match')).toBeUndefined();
  });
});

describe('partial rules never replace the confidence review', () => {
  const slot = 'Scanned copy of the bank passbook';
  const view = (review: string): DocumentViewLike => ({
    state: review,
    quality: { issues: [] },
    extraction: {
      status: 'COMPLETED',
      classification: { type: 'BANK_PASSBOOK', confidence: 0.99, matches_slot: true },
      review_status: review,
      review_threshold: 0.85,
      fields: [
        { name: 'account_holder_name', value: 'x', review: 'AUTO_ACCEPTED' },
        { name: 'bank_account', value: 'y', review },
      ],
      eligibility_mismatches: null,
      processed_at: '2026-09-30T10:00:00.000Z',
    },
  });
  const passes = verifyDocument('BANK_PASSBOOK', { account_holder_name: 'Asha Verma' }, ctx);
  const fails = verifyDocument('BANK_PASSBOOK', { account_holder_name: 'Sunita Munda' }, ctx);

  it('passing the rules does not verify a doubtful reading', () => {
    expect(slotResult(slot, view('AUTO_ACCEPTED'), false, passes).outcome).toBe('VERIFIED');
    expect(slotResult(slot, view('NEEDS_REVIEW'), false, passes).outcome).toBe('RECEIVED_REVIEW');
  });

  it('a failed rule flags it and keeps the doubtful fields; an officer settles both', () => {
    const r = slotResult(slot, view('NEEDS_REVIEW'), false, fails);
    expect(r.outcome).toBe('RECEIVED_FLAGGED');
    expect(r.reasons.map((x) => x.code)).toEqual(['rule_failed', 'low_confidence']);
    expect(r.review_fields).toEqual(['account_holder_name', 'bank_account']);
    expect(slotResult(slot, view('OFFICER_CONFIRMED'), false, fails).outcome).toBe('VERIFIED');
  });
});
