import { safeDetail } from './audit-events';

describe('audit events: safeDetail', () => {
  it('keeps allowlisted keys whose values are enum codes', () => {
    expect(
      safeDetail({
        from_stage: 'SUBMITTED',
        to_stage: 'INO_VERIFIED',
        status: 'OPEN',
        severity: 'HIGH',
      }),
    ).toEqual({
      from_stage: 'SUBMITTED',
      to_stage: 'INO_VERIFIED',
      status: 'OPEN',
      severity: 'HIGH',
    });
  });

  it('keeps lowercase codes such as document types', () => {
    expect(safeDetail({ document_type: 'income_certificate' })).toEqual({
      document_type: 'income_certificate',
    });
  });

  it('drops keys outside the allowlist, even if they look like codes', () => {
    expect(safeDetail({ category: 'ST', gender: 'FEMALE', status: 'PAID' })).toEqual({
      status: 'PAID',
    });
  });

  it('drops values that are not enum codes (names, numbers, free text, objects)', () => {
    expect(
      safeDetail({
        status: 'Kusum Beck',
        decision: 'approved after call',
        outcome: 42,
        severity: { level: 'HIGH' },
        current_stage: 'x',
        stage: '12abc',
        document_type: 'bonafide certificate',
      }),
    ).toEqual({});
  });

  it('handles null and missing values', () => {
    expect(safeDetail(null)).toEqual({});
    expect(safeDetail({ status: null })).toEqual({});
  });
});
