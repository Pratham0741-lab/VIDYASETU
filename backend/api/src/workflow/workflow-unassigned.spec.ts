import { AppRole } from '../auth/roles';
import { WorkflowService } from './workflow.service';

// Unassigned districts (FINISH_LINE_AUDIT H2): the state officer and the
// Ministry see, with their queue, the applications whose district has no
// active institute and district officer. Lower roles never get the list.
function setup(unassignedRows: unknown[]) {
  const client = {
    application: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue(unassignedRows),
  };
  const svc = new WorkflowService({ client } as never, {} as never, {} as never, {} as never);
  return { svc, client };
}
const actor = (role: string) => ({ userId: 'u1', role }) as never;
const ranchi = {
  id: 'a1',
  application_no: 'VS-2026-000001',
  current_stage: 'SUBMITTED',
  jurisdiction_state: 'Jharkhand',
  jurisdiction_district: 'Ranchi',
  institution_code: null,
  submitted_at: new Date('2026-12-06T10:00:00Z'),
  unassigned_district_at: new Date('2026-12-06T10:00:00Z'),
};

describe('unassigned districts in the queue', () => {
  it.each([AppRole.STATE_NODAL_OFFICER, AppRole.MINISTRY_OFFICER])(
    '%s sees them, each with the reason UNASSIGNED_DISTRICT',
    async (role) => {
      const { svc, client } = setup([ranchi]);
      const q = await svc.queue(actor(role));
      expect(q.unassigned).toEqual({
        count: 1,
        applications: [{ ...ranchi, reason: 'UNASSIGNED_DISTRICT' }],
      });
      const sql = (client.$queryRaw.mock.calls[0][0] as string[]).join('?');
      expect(sql).toContain('district_reviewers_available');
      expect(sql).toContain("'SUBMITTED', 'INO_VERIFIED', 'DNO_VERIFIED', 'DEFECTIVE'");
    },
  );

  it.each([AppRole.INSTITUTE_NODAL_OFFICER, AppRole.DISTRICT_NODAL_OFFICER])(
    '%s does not get the list (and it is not queried)',
    async (role) => {
      const { svc, client } = setup([ranchi]);
      const q = await svc.queue(actor(role));
      expect(q).not.toHaveProperty('unassigned');
      expect(client.$queryRaw).not.toHaveBeenCalled();
    },
  );
});
