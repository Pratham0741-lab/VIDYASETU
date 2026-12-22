import { AppError } from './errors/app-error';
import { ErrorCode } from './errors/error-code.enum';

/**
 * States and districts: one spelling everywhere.
 *
 * Officer scope (RLS and applicationScopeFor) matches an application's
 * jurisdiction_state / jurisdiction_district to the officer's with plain `=`.
 * "gumla", "Gumla " and "GUMLA" used to be three districts, and an
 * application typed one way was invisible to an officer provisioned another
 * way (no INO or DNO queue: an orphan). So every write normalises the name:
 *
 *   trim, collapse inner whitespace, then initcap (first letter of each word
 *   upper case, the rest lower case; a word is a run of letters and digits).
 *
 * This is exactly PostgreSQL's initcap(regexp_replace(btrim(x), '\s+', ' ',
 * 'g')): the trigger vs_normalize_place() (migration
 * 20261206120000_place_name_normalisation) applies the same rule to every
 * row, so a write that bypasses the api cannot reintroduce a variant.
 *
 * Where the state has a controlled list (DISTRICTS_BY_STATE: the pilot
 * state), the district must also be on it. Every name on the list is already
 * in the normalised form, so normalisation alone finds it.
 */

/** The 24 districts of Jharkhand (the pilot state), in their normalised form. */
export const JHARKHAND_DISTRICTS = [
  'Bokaro',
  'Chatra',
  'Deoghar',
  'Dhanbad',
  'Dumka',
  'East Singhbhum',
  'Garhwa',
  'Giridih',
  'Godda',
  'Gumla',
  'Hazaribagh',
  'Jamtara',
  'Khunti',
  'Koderma',
  'Latehar',
  'Lohardaga',
  'Pakur',
  'Palamu',
  'Ramgarh',
  'Ranchi',
  'Sahebganj',
  'Seraikela Kharsawan',
  'Simdega',
  'West Singhbhum',
] as const;

/** States with a controlled district list. Keys and values are normalised. */
export const DISTRICTS_BY_STATE: Readonly<Record<string, readonly string[]>> = {
  Jharkhand: JHARKHAND_DISTRICTS,
};

/** The normalised form of a state or district name; null for null/blank. */
export function normalizePlaceName(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const collapsed = value.trim().replace(/\s+/g, ' ');
  if (collapsed === '') return null;
  return collapsed
    .toLowerCase()
    .replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

function invalid(field: string, constraint: string, message: string): AppError {
  return new AppError(ErrorCode.VALIDATION_ERROR, {
    details: [{ field, constraints: { [constraint]: message } }],
  });
}

/**
 * Normalises a state + district pair and checks the district against the
 * state's controlled list (when the state has one). Throws VALIDATION_ERROR
 * naming `fields.district` when the district is not on the list, or is
 * missing while `districtRequired`.
 */
export function canonicalPlace(
  state: string | null | undefined,
  district: string | null | undefined,
  options: { districtRequired: boolean; fields?: { state: string; district: string } },
): { state: string | null; district: string | null } {
  const fields = options.fields ?? { state: 'domicile_state', district: 'domicile_district' };
  const s = normalizePlaceName(state);
  const d = normalizePlaceName(district);
  if (d === null) {
    if (options.districtRequired) {
      throw invalid(fields.district, 'required', `${fields.district} is required`);
    }
    return { state: s, district: null };
  }
  const list = s ? DISTRICTS_BY_STATE[s] : undefined;
  if (list && !list.includes(d)) {
    throw invalid(
      fields.district,
      'isDistrictOfState',
      `${fields.district} must be one of the districts of ${s}`,
    );
  }
  return { state: s, district: d };
}
