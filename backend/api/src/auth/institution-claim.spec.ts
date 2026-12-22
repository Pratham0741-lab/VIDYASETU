import { actorFromClaims } from './actor';
import { AuthService } from './auth.service';
import { AppRole } from './roles';

// Step 3b: an institute officer's scope is its institution, so its access token
// carries institution_code; other roles carry null (their scope is unchanged).
const service = new AuthService({} as never, {} as never, {} as never, {} as never);
const claimsFor = (account: unknown) =>
  (
    service as unknown as { claimsFor: (a: unknown) => Promise<Record<string, unknown> | null> }
  ).claimsFor(account);
const account = (role: string, institution_code: string | null) => ({
  id: 'acc-1',
  is_active: true,
  officer: {
    id: 'off-1',
    is_active: true,
    role: { name: role },
    jurisdiction_state: 'Jharkhand',
    jurisdiction_district: 'Gumla',
    institution_code,
  },
});

describe('access-token claims: institution_code (Step 3b)', () => {
  it('an institute officer carries its institution code', async () => {
    expect(await claimsFor(account(AppRole.INSTITUTE_NODAL_OFFICER, 'JH-GUM-01'))).toMatchObject({
      role: AppRole.INSTITUTE_NODAL_OFFICER,
      jurisdiction_district: 'Gumla',
      institution_code: 'JH-GUM-01',
    });
  });

  it('a district officer carries none, even if a code is on its row', async () => {
    expect(await claimsFor(account(AppRole.DISTRICT_NODAL_OFFICER, 'JH-GUM-01'))).toMatchObject({
      institution_code: null,
    });
  });

  it('the actor reads it; a token issued before Step 3b gives null', () => {
    const base = {
      sub: 'acc-1',
      role: AppRole.INSTITUTE_NODAL_OFFICER,
      officer_id: 'off-1',
      jurisdiction_state: 'Jharkhand',
      jurisdiction_district: 'Gumla',
    };
    expect(actorFromClaims({ ...base, institution_code: 'JH-GUM-01' }).institutionCode).toBe(
      'JH-GUM-01',
    );
    expect(actorFromClaims(base).institutionCode).toBeNull();
  });
});
