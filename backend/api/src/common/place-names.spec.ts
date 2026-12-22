import { AppError } from './errors/app-error';
import { JHARKHAND_DISTRICTS, canonicalPlace, normalizePlaceName } from './place-names';

describe('place names', () => {
  it('"gumla", "Gumla " and "GUMLA" are one district', () => {
    const forms = ['gumla', 'Gumla ', 'GUMLA', '  gUmLa\t'].map(normalizePlaceName);
    expect(new Set(forms)).toEqual(new Set(['Gumla']));
  });

  it('collapses inner whitespace and capitalises every word', () => {
    expect(normalizePlaceName('  east   SINGHBHUM ')).toBe('East Singhbhum');
    expect(normalizePlaceName('seraikela-kharsawan')).toBe('Seraikela-Kharsawan');
  });

  it('blank and missing are null', () => {
    expect(normalizePlaceName('   ')).toBeNull();
    expect(normalizePlaceName(null)).toBeNull();
    expect(normalizePlaceName(undefined)).toBeNull();
  });

  it('every listed district is already in its normalised form', () => {
    for (const d of JHARKHAND_DISTRICTS) expect(normalizePlaceName(d)).toBe(d);
  });

  it('checks the district against the state list, case-insensitively', () => {
    expect(canonicalPlace(' jharkhand', 'KHUNTI ', { districtRequired: true })).toEqual({
      state: 'Jharkhand',
      district: 'Khunti',
    });
    expect(() => canonicalPlace('Jharkhand', 'Gumlaa', { districtRequired: true })).toThrow(
      AppError,
    );
  });

  it('a required district cannot be blank', () => {
    try {
      canonicalPlace('Jharkhand', ' ', { districtRequired: true });
      throw new Error('expected a validation error');
    } catch (e) {
      expect((e as AppError).details).toEqual([
        { field: 'domicile_district', constraints: { required: 'domicile_district is required' } },
      ]);
    }
  });

  it('states without a list are normalised, not refused', () => {
    expect(canonicalPlace('odisha', ' sundargarh', { districtRequired: true })).toEqual({
      state: 'Odisha',
      district: 'Sundargarh',
    });
  });

  it('an optional district may be absent (state-level officers)', () => {
    expect(
      canonicalPlace('JHARKHAND', null, {
        districtRequired: false,
        fields: { state: 'jurisdiction_state', district: 'jurisdiction_district' },
      }),
    ).toEqual({ state: 'Jharkhand', district: null });
  });
});
