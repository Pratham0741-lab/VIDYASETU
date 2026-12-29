import { evaluateScheme } from '../schemes/eligibility-engine';
import { toPersisted } from '../schemes/redaction';
import { refusedRules, StoredRule } from './gate-refusal';

const config = {
  rules: [
    {
      id: 'income',
      type: 'eligibility',
      expr: 'applicant.family_income_annual <= params.income_ceiling',
      params: { income_ceiling: 250000 },
      message_key: 'err.income_ceiling_exceeded',
    },
    {
      id: 'category',
      type: 'eligibility',
      expr: 'applicant.category in params.allowed_categories',
      params: { allowed_categories: ['ST', 'PVTG'] },
      message_key: 'err.category_ineligible',
    },
    {
      id: 'class',
      type: 'eligibility',
      expr: 'applicant.class_level in params.eligible_classes && applicant.academic_year_number <= params.max_academic_years',
      params: { eligible_classes: ['IX', 'X'], max_academic_years: 2 },
      message_key: 'err.pre_matric_class_or_tenure_exceeded',
    },
  ],
};
const good = {
  family_income_annual: 200000,
  category: 'ST',
  class_level: 'IX',
  academic_year_number: 1,
};
const evaluate = (profile: object) =>
  evaluateScheme(config, profile as Record<string, unknown>).rules;
/** What the gate leaves in rule_evaluations: the redacted record of each failed rule. */
const stored = (profile: object): StoredRule[] =>
  evaluate(profile)
    .filter((r) => r.verdict === 'FAIL')
    .map((r) => ({
      rule_id: r.rule_id,
      message_key: r.message_key,
      trace: JSON.parse(JSON.stringify(toPersisted(r).trace)) as unknown,
    }));

describe('why the automatic check returned an application', () => {
  const bad = { ...good, family_income_annual: 700000, category: 'OBC' };

  it('shows the applicant their own value beside the limit', () => {
    expect(refusedRules(stored(bad), evaluate(bad))).toEqual([
      {
        rule_id: 'income',
        message_key: 'err.income_ceiling_exceeded',
        field: 'family_income_annual',
        yours: 700000,
        limit: 250000,
        passes_now: false,
      },
      {
        rule_id: 'category',
        message_key: 'err.category_ineligible',
        field: 'category',
        yours: 'OBC',
        limit: ['ST', 'PVTG'],
        passes_now: false,
      },
    ]);
  });

  it('shows anyone else the rule and its limit, never the applicant’s value', () => {
    const seen = refusedRules(stored(bad), null);
    expect(seen.map((r) => [r.field, r.yours, r.limit, r.passes_now])).toEqual([
      ['family_income_annual', null, 250000, null],
      ['category', null, ['ST', 'PVTG'], null],
    ]);
  });

  it('says so when the corrected details would pass', () => {
    const now = refusedRules(stored(bad), evaluate({ ...bad, family_income_annual: 240000 }));
    expect(now.map((r) => r.passes_now)).toEqual([true, false]);
    // The income on record then is withheld from storage, and is not guessed from today's.
    expect(now[0]).toMatchObject({ yours: null, limit: 250000 });
  });

  it('leaves a rule undecided when an answer is no longer there', () => {
    const wrong = { ...good, class_level: 'XII' };
    const without = Object.fromEntries(Object.entries(wrong).filter(([k]) => k !== 'class_level'));
    expect(refusedRules(stored(wrong), evaluate(without))[0]).toMatchObject({
      rule_id: 'class',
      passes_now: null,
    });
  });

  it('names the detail that failed when a rule reads several', () => {
    const long = { ...good, academic_year_number: 4 };
    expect(refusedRules(stored(long), evaluate(long))[0]).toMatchObject({
      field: 'academic_year_number',
      yours: 4,
      limit: 2,
    });
  });

  it('survives a stored record it cannot read', () => {
    expect(
      refusedRules([{ rule_id: 'x', message_key: null, trace: { skipped: 'y' } }], [])[0],
    ).toEqual({
      rule_id: 'x',
      message_key: null,
      field: null,
      yours: null,
      limit: null,
      passes_now: null,
    });
  });
});
