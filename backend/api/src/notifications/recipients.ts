/**
 * Does an officer's jurisdiction cover an application's? The same rule as
 * the applications RLS policy and applicationScopeFor (Phase 2), stated for
 * one (officer, application) pair: NULL state = national; state with NULL
 * district = that state; state + district = that district. (The policy's
 * "assigned officer" branch is about one application's assignee and is not
 * a broadcast audience.) An institute officer is covered only for its own
 * institution (Step 3b). A national-audience intent (no application
 * jurisdiction) covers every officer of the role.
 */
export function officerCovers(
  officer: {
    jurisdiction_state: string | null;
    jurisdiction_district: string | null;
    role?: { name: string } | null;
    institution_code?: string | null;
  },
  target: {
    jurisdiction_state: string | null;
    jurisdiction_district: string | null;
    institution_code?: string | null;
  },
): boolean {
  if (target.jurisdiction_state === null) return true;
  if (officer.jurisdiction_state === null) return true;
  if (officer.jurisdiction_state !== target.jurisdiction_state) return false;
  if (officer.jurisdiction_district === null) return true;
  if (officer.jurisdiction_district !== target.jurisdiction_district) return false;
  // Step 3b / UI Stage 0: an institute officer is covered only for its own
  // institution, the same rule as officer_sees_application. No code on either
  // side covers nothing.
  if (officer.role?.name === 'INSTITUTE_NODAL_OFFICER') {
    return !!officer.institution_code && officer.institution_code === target.institution_code;
  }
  return true;
}
