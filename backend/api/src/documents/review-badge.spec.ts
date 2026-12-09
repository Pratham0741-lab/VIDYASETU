import type { RuleCheck } from './document-verification';
import { reviewBadge } from './review-badge';

const check = (over: Partial<RuleCheck>): RuleCheck => ({
  rule: 'name_match',
  field: 'applicant_name',
  mandatory: true,
  status: 'PASS',
  extracted: 'Kusum Beck',
  expected: 'Kusum Beck',
  ...over,
});

describe('reviewBadge', () => {
  it('a failed name match is never "Auto-accepted": Needs review, with the reason', () => {
    const badge = reviewBadge('AUTO_ACCEPTED', {
      checks: [
        check({ status: 'FAIL', extracted: 'Prem Bage' }),
        check({ rule: 'income_within_tolerance', field: 'family_income_annual', status: 'PASS' }),
      ],
    });
    expect(badge).toEqual({
      status: 'NEEDS_REVIEW',
      reasons: [
        {
          rule: 'name_match',
          field: 'applicant_name',
          status: 'FAIL',
          extracted: 'Prem Bage',
          expected: 'Kusum Beck',
        },
      ],
    });
  });

  it('a mandatory value that was not read needs review; an optional one does not', () => {
    expect(
      reviewBadge('AUTO_ACCEPTED', { checks: [check({ status: 'NOT_READ', extracted: null })] })
        .status,
    ).toBe('NEEDS_REVIEW');
    expect(
      reviewBadge('AUTO_ACCEPTED', {
        checks: [check({ mandatory: false, status: 'NOT_READ', extracted: null })],
      }).status,
    ).toBe('AUTO_ACCEPTED');
  });

  it('every rule passed: the OCR routing stands', () => {
    expect(reviewBadge('AUTO_ACCEPTED', { checks: [check({})] })).toEqual({
      status: 'AUTO_ACCEPTED',
      reasons: [],
    });
    expect(reviewBadge('NEEDS_REVIEW', null).status).toBe('NEEDS_REVIEW');
    expect(reviewBadge(null, null).status).toBeNull();
  });

  it('an officer decision stands even if a rule failed', () => {
    expect(reviewBadge('OFFICER_CONFIRMED', { checks: [check({ status: 'FAIL' })] }).status).toBe(
      'OFFICER_CONFIRMED',
    );
  });

  it('a photograph or signature is a visual check, whatever the OCR said', () => {
    expect(reviewBadge('NEEDS_REVIEW', { checks: [check({ status: 'FAIL' })] }, true)).toEqual({
      status: 'VISUAL_CHECK',
      reasons: [],
    });
  });
});
