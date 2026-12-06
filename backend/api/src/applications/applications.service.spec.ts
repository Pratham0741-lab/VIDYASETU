import type { Actor } from '../auth/actor';
import { AppRole } from '../auth/roles';
import { canonicalPlace } from '../common/place-names';
import { applicationScopeFor } from '../database/jurisdiction-scope';
import { InstitutionsService } from '../institutions/institutions.service';
import { ApplicationsService } from './applications.service';

const actor = { accountId: 'acc-1', role: 'APPLICANT', officerId: null } as unknown as Actor;
const VERSION = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

function setup(
  applicant: Record<string, unknown>,
  reviewers: boolean | null = true,
  institutionReviewer: boolean | null = true,
) {
  const client = {
    $queryRaw: jest.fn(() =>
      Promise.resolve([{ available: reviewers, institution_available: institutionReviewer }]),
    ),
    applicant: {
      findUnique: jest.fn(() =>
        Promise.resolve({ id: 'applicant-1', domicile_state: 'Jharkhand', ...applicant }),
      ),
    },
    schemeVersion: {
      findUnique: jest.fn(() =>
        Promise.resolve({ id: VERSION, scheme_id: 's1', status: 'active' }),
      ),
    },
    application: {
      create: jest.fn(() => Promise.resolve({ id: 'app-1' })),
      findFirst: jest.fn(() => Promise.resolve({ id: 'app-1', current_stage: 'SUBMITTED' })),
    },
    applicationDraft: { create: jest.fn(() => Promise.resolve({ id: 'd1' })) },
    // UI Stage 0: the institution registry (only active rows are asked for).
    institution: {
      findFirst: jest.fn(({ where }: { where: { code: string } }) =>
        Promise.resolve(REGISTRY.find((i) => i.code === where.code) ?? null),
      ),
    },
  };
  const workflow = {
    initialStageColumns: jest.fn(() => ({ current_stage: 'SUBMITTED' })),
    runAutomatic: jest.fn(),
  };
  const privacy = { missingForSubmission: jest.fn(() => Promise.resolve([])) };
  const institutions = new InstitutionsService({ client } as never);
  const service = new ApplicationsService(
    { client } as never,
    workflow as never,
    privacy as never,
    institutions,
  );
  return { service, client, workflow };
}

const REGISTRY = [
  { code: 'JH-GUM-01', name: 'Koel Valley Degree College', state: 'Jharkhand', district: 'Gumla' },
  { code: 'JH-GUM-09', name: 'A college with no officer', state: 'Jharkhand', district: 'Gumla' },
];

const dto = {
  scheme_version_id: VERSION,
  academic_year: '2026-27',
  declared: { education_level: 'UG' },
};

describe('ApplicationsService.create: one submission gate (FINISH_LINE_AUDIT H3)', () => {
  it('POST /applications waits in SUBMITTED for its documents, like the portal', async () => {
    const { service, client, workflow } = setup({ domicile_district: 'Gumla' });
    const result = await service.create(actor, dto);
    expect(workflow.runAutomatic).not.toHaveBeenCalled();
    expect(result.eligibility_gate).toBeNull();
    expect(result.current_stage).toBe('SUBMITTED');
    // The declared answers wait on a frozen draft, where documents/complete reads them.
    expect(client.applicationDraft.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: 'SUBMITTED',
        submitted_application_id: 'app-1',
        declared: { education_level: 'UG' },
      }),
      select: { id: true },
    });
  });

  it('the portal path (fromDraft) freezes its own draft: no second draft row', async () => {
    const { service, client, workflow } = setup({ domicile_district: 'Gumla' });
    await service.create(actor, dto, true);
    expect(client.applicationDraft.create).not.toHaveBeenCalled();
    expect(workflow.runAutomatic).not.toHaveBeenCalled();
  });

  it('a recorded field in the declared answers is refused at once, before anything is written', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' });
    await expect(
      service.create(actor, { ...dto, declared: { category: 'ST' } }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(client.application.create).not.toHaveBeenCalled();
  });

  it('an applicant without a district is refused: the application would reach no INO or DNO', async () => {
    const { service, client } = setup({ domicile_district: null });
    await expect(service.create(actor, dto)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'domicile_district_missing' },
    });
    expect(client.application.create).not.toHaveBeenCalled();
  });

  it.each([false, null])(
    'a district with no institute and district officer is accepted and recorded as unassigned (%s)',
    async (reviewers) => {
      const { service, client } = setup({ domicile_district: 'Ranchi' }, reviewers);
      await service.create(actor, dto);
      expect(client.application.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            jurisdiction_district: 'Ranchi',
            unassigned_district_at: expect.any(Date),
          }),
        }),
      );
    },
  );

  it('a district with reviewers is not marked unassigned', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' }, true);
    await service.create(actor, dto);
    expect(client.application.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unassigned_district_at: null,
          unassigned_institution_at: null,
        }),
      }),
    );
  });

  it.each([false, null])(
    'Step 3b: an institution with no active institute officer is accepted and recorded as unassigned (%s)',
    async (institutionReviewer) => {
      const { service, client } = setup({ domicile_district: 'Gumla' }, true, institutionReviewer);
      await service.create(actor, dto);
      expect(client.application.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            current_stage: 'SUBMITTED',
            unassigned_district_at: null,
            unassigned_institution_at: expect.any(Date),
          }),
        }),
      );
    },
  );

  it('Step 3b: an unassigned district is listed as that, not also as an unassigned institution', async () => {
    const { service, client } = setup({ domicile_district: 'Ranchi' }, false, false);
    await service.create(actor, dto);
    expect(client.application.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unassigned_district_at: expect.any(Date),
          unassigned_institution_at: null,
        }),
      }),
    );
  });

  it('the jurisdiction is stored normalised', async () => {
    const { service, client } = setup({
      domicile_state: ' jharkhand',
      domicile_district: 'GUMLA ',
    });
    await service.create(actor, dto);
    expect(client.application.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          jurisdiction_state: 'Jharkhand',
          jurisdiction_district: 'Gumla',
        }),
      }),
    );
  });
});

describe('"gumla", "Gumla " and "GUMLA" reach the same officers (FINISH_LINE_AUDIT H2)', () => {
  const officer = (role: AppRole, district: string | null) =>
    ({
      accountId: 'o',
      officerId: 'off-1',
      role,
      jurisdictionState: 'Jharkhand',
      jurisdictionDistrict: district,
      institutionCode: role === AppRole.INSTITUTE_NODAL_OFFICER ? 'JH-GUM-01' : null,
    }) as unknown as Actor;

  it.each(['gumla', 'Gumla ', 'GUMLA'])(
    'an application from "%s" (JH-GUM-01) is in the JH-GUM-01 INO, Gumla DNO and Jharkhand SNO scope',
    async (typed) => {
      const { service, client } = setup({ domicile_state: 'jharkhand ', domicile_district: typed });
      await service.create(actor, { ...dto, institution_code: 'JH-GUM-01' });
      const data = (
        client.application.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }]
      )[0].data;
      // The officers' own jurisdiction goes through the same normaliser when provisioned.
      const gumla = canonicalPlace('Jharkhand', 'Gumla', { districtRequired: false });
      for (const o of [
        officer(AppRole.INSTITUTE_NODAL_OFFICER, gumla.district),
        officer(AppRole.DISTRICT_NODAL_OFFICER, gumla.district),
        officer(AppRole.STATE_NODAL_OFFICER, null),
      ]) {
        const scope = applicationScopeFor(o) as { OR: Array<Record<string, unknown>> };
        const territorial = scope.OR[0];
        // RLS and the application-layer scope compare with `=`: every scoped column must be equal.
        for (const [col, value] of Object.entries(territorial)) expect(data[col]).toBe(value);
      }
    },
  );
});

describe('ApplicationsService.create: the institution comes from the registry (UI Stage 0)', () => {
  it('a code not on the list is refused on institution_code, before anything is written', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' });
    const err = await service
      .create(actor, { ...dto, institution_code: 'JH-GUM-99', institution_name: 'Typed by hand' })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'institution_code', constraints: { isKnownInstitution: expect.any(String) } },
      ],
    });
    expect(client.application.create).not.toHaveBeenCalled();
    expect(client.applicationDraft.create).not.toHaveBeenCalled();
  });

  it('a listed code is stored as listed, and the registry name fills a missing institution_name', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' });
    await service.create(actor, { ...dto, institution_code: ' JH-GUM-01 ' });
    expect(client.application.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        institution_code: 'JH-GUM-01',
        institution_name: 'Koel Valley Degree College',
      }),
      select: { id: true },
    });
  });

  it('a name the form sends is kept', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' });
    await service.create(actor, {
      ...dto,
      institution_code: 'JH-GUM-01',
      institution_name: 'Koel Valley (main campus)',
    });
    expect(client.application.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ institution_name: 'Koel Valley (main campus)' }),
      select: { id: true },
    });
  });

  it('a listed institution with no institute officer is accepted and recorded as unassigned', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' }, true, false);
    await service.create(actor, { ...dto, institution_code: 'JH-GUM-09' });
    expect(client.application.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        institution_code: 'JH-GUM-09',
        unassigned_institution_at: expect.any(Date),
      }),
      select: { id: true },
    });
  });

  it('no institution at all is still accepted (optional, as before)', async () => {
    const { service, client } = setup({ domicile_district: 'Gumla' });
    await service.create(actor, dto);
    expect(client.institution.findFirst).not.toHaveBeenCalled();
    expect(client.application.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ institution_code: null }),
      select: { id: true },
    });
  });
});
