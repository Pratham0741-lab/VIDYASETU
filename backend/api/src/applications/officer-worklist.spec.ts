import type { Actor } from '../auth/actor';
import { AppRole } from '../auth/roles';
import { AppError } from '../common/errors/app-error';
import type { DbContext } from '../database/db-context';
import { OfficerWorklistService } from './officer-worklist';

const actor = (role: AppRole): Actor => ({ role }) as unknown as Actor;

function setup(opts: { rows?: unknown[]; total?: number; ids?: string[] } = {}) {
  const application = {
    groupBy: jest.fn(() =>
      Promise.resolve([
        { current_stage: 'INO_VERIFIED', _count: { _all: 4 } },
        { current_stage: 'DEFECTIVE', _count: { _all: 2 } },
        { current_stage: 'DNO_VERIFIED', _count: { _all: 3 } },
      ]),
    ),
    count: jest.fn(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(where && 'AND' in where ? (opts.total ?? 0) : 1),
    ),
    findMany: jest.fn(() => Promise.resolve(opts.rows ?? [])),
  };
  const $queryRaw = jest.fn(() => Promise.resolve((opts.ids ?? []).map((id) => ({ id }))));
  const client = { application, $queryRaw };
  const service = new OfficerWorklistService({ client } as unknown as DbContext);
  return { service, application, $queryRaw };
}

describe('OfficerWorklistService.summary (GET /officer/summary)', () => {
  it("counts every stage and the caller's queue (institute officer: INO_VERIFIED)", async () => {
    const { service, $queryRaw } = setup();
    const s = await service.summary(actor(AppRole.INSTITUTE_NODAL_OFFICER));
    expect(s.actionable_stages).toEqual(['INO_VERIFIED']);
    expect(s.actionable).toBe(4);
    expect(s.by_stage).toMatchObject({
      INO_VERIFIED: 4,
      DEFECTIVE: 2,
      DNO_VERIFIED: 3,
      SUBMITTED: 0,
    });
    expect(s.flagged).toBe(1);
    expect(s.held).toBe(1);
    // Below the state, the unassigned counts are neither computed nor returned.
    expect(s).not.toHaveProperty('unassigned_district');
    expect($queryRaw).not.toHaveBeenCalled();
  });

  it('adds unassigned district and institution counts for the state officer', async () => {
    const { service, $queryRaw } = setup({ ids: ['a', 'b'] });
    const s = await service.summary(actor(AppRole.STATE_NODAL_OFFICER));
    expect(s.unassigned_district).toBe(2);
    expect(s.unassigned_institution).toBe(2);
    expect($queryRaw).toHaveBeenCalledTimes(2);
  });
});

describe('OfficerWorklistService.list (GET /officer/applications)', () => {
  const row = {
    id: 'x',
    application_no: 'VS-1',
    scheme: { code: 'NFST', name: 'Fellowship' },
    fraud_flags: [
      { severity: 'HIGH', status: 'OPEN' },
      { severity: 'LOW', status: 'OPEN' },
    ],
  };

  it('pages, filters and flattens scheme and flags (no personal data selected)', async () => {
    const { service, application } = setup({ rows: [row], total: 31 });
    const page = await service.list(actor(AppRole.DISTRICT_NODAL_OFFICER), {
      scheme: 'NFST',
      stage: 'DNO_VERIFIED',
      flagged: 'true',
      q: 'vs-1',
      page: 2,
      page_size: 10,
    });
    expect(page).toMatchObject({ total: 31, page: 2, page_size: 10 });
    expect(page.items[0]).toMatchObject({ scheme_code: 'NFST', open_flags: 2, held: true });
    expect(page.items[0]).not.toHaveProperty('fraud_flags');
    const args = application.findMany.mock.calls[0] as unknown as [
      { skip: number; take: number; where: { AND: unknown[] }; select: Record<string, unknown> },
    ];
    expect(args[0].skip).toBe(10);
    expect(args[0].take).toBe(10);
    expect(args[0].where.AND).toHaveLength(4);
    expect(args[0].where.AND).toContainEqual({ current_stage: { in: ['DNO_VERIFIED'] } });
    for (const pii of ['applicant_id', 'applicant', 'bank_account', 'first_name']) {
      expect(args[0].select).not.toHaveProperty(pii);
    }
  });

  it('restricts the queue filter to the stages the role acts in', async () => {
    const { service, application } = setup();
    await service.list(actor(AppRole.STATE_NODAL_OFFICER), { actionable: 'true' });
    const args = application.findMany.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }];
    expect(args[0].where.AND).toEqual([{ current_stage: { in: ['SNO_VERIFIED'] } }]);
  });

  it('lets only the state officer and the Ministry filter unassigned applications', async () => {
    const { service, application } = setup({ ids: ['u1'] });
    await expect(
      service.list(actor(AppRole.DISTRICT_NODAL_OFFICER), { unassigned: 'district' }),
    ).rejects.toBeInstanceOf(AppError);
    await service.list(actor(AppRole.MINISTRY_OFFICER), { unassigned: 'institution' });
    const args = application.findMany.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }];
    expect(args[0].where.AND).toEqual([{ id: { in: ['u1'] } }]);
  });
});
