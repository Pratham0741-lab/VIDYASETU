import { TrackController } from './track.controller';
import { buildTrackSteps, TrackService } from './track.service';

const T0 = new Date('2026-08-18T10:00:00Z');
const at = (h: number) => new Date(T0.getTime() + h * 3_600_000).toISOString();

const row = (over: Partial<Parameters<typeof buildTrackSteps>[0]> = {}) => ({
  application_no: 'VS-2025-26-363F036368',
  academic_year: '2025-26',
  scheme_name: 'Sample scheme',
  current_stage: 'SUBMITTED',
  submitted_at: T0,
  stage_entered_at: T0,
  transitions: [] as Array<{ from: string; to: string; at: string }>,
  selected_at: null as Date | null,
  sanctioned_at: null as Date | null,
  ministry_at: null as Date | null,
  paid_at: null as Date | null,
  ...over,
});

const states = (r: ReturnType<typeof row>) => buildTrackSteps(r).map((s) => s.state);

describe('buildTrackSteps (public track timeline)', () => {
  const P = 'pending';
  it('just submitted: submitted done, with the institute, the rest not started', () => {
    const steps = buildTrackSteps(row());
    expect(steps.map((s) => s.key)).toEqual([
      'SUBMITTED',
      'INSTITUTE',
      'DISTRICT',
      'STATE',
      'MINISTRY',
      'SELECTED',
      'SANCTIONED',
      'PAID',
    ]);
    expect(steps.map((s) => s.state)).toEqual(['done', 'current', P, P, P, P, P, P]);
    expect(steps[0].at).toBe(T0.toISOString());
    expect(steps[1].at).toBeNull();
  });

  it('with the institute officer (INO_VERIFIED): the institute step is still current', () => {
    expect(
      states(
        row({
          current_stage: 'INO_VERIFIED',
          transitions: [{ from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) }],
        }),
      ).slice(0, 3),
    ).toEqual(['done', 'current', P]);
  });

  it('verified by the institute, with the district: dates come from the stage changes', () => {
    const steps = buildTrackSteps(
      row({
        current_stage: 'DNO_VERIFIED',
        transitions: [
          { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
          { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(2) },
        ],
      }),
    );
    expect(steps.slice(0, 4).map((s) => s.state)).toEqual(['done', 'done', 'current', P]);
    expect(steps[1].at).toBe(at(2));
  });

  it('returned for correction by the institute officer: shown on the institute step', () => {
    const steps = buildTrackSteps(
      row({
        current_stage: 'DEFECTIVE',
        transitions: [
          { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
          { from: 'INO_VERIFIED', to: 'DEFECTIVE', at: at(2) },
        ],
      }),
    );
    expect(steps.slice(0, 3).map((s) => s.state)).toEqual(['done', 'returned', P]);
    expect(steps[1].at).toBe(at(2));
  });

  it('returned by the district officer: institute done, returned on the district step', () => {
    expect(
      states(
        row({
          current_stage: 'DEFECTIVE',
          transitions: [
            { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
            { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(2) },
            { from: 'DNO_VERIFIED', to: 'DEFECTIVE', at: at(3) },
          ],
        }),
      ).slice(0, 4),
    ).toEqual(['done', 'done', 'returned', P]);
  });

  it('refused by the automatic check right after submission: returned before the institute', () => {
    expect(
      states(
        row({
          current_stage: 'DEFECTIVE',
          transitions: [{ from: 'SUBMITTED', to: 'DEFECTIVE', at: at(1) }],
        }),
      ).slice(0, 3),
    ).toEqual(['done', 'returned', P]);
  });

  it('resubmitted and verified again: the latest verification date counts', () => {
    const steps = buildTrackSteps(
      row({
        current_stage: 'DNO_VERIFIED',
        transitions: [
          { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
          { from: 'INO_VERIFIED', to: 'DEFECTIVE', at: at(2) },
          { from: 'DEFECTIVE', to: 'INO_VERIFIED', at: at(3) },
          { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(4) },
        ],
      }),
    );
    expect(steps.slice(0, 3).map((s) => s.state)).toEqual(['done', 'done', 'current']);
    expect(steps[1].at).toBe(at(4));
  });

  it('not approved by the state officer: rejected on the state step, nothing after it', () => {
    expect(
      states(
        row({
          current_stage: 'REJECTED',
          transitions: [
            { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
            { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(2) },
            { from: 'DNO_VERIFIED', to: 'SNO_VERIFIED', at: at(3) },
            { from: 'SNO_VERIFIED', to: 'REJECTED', at: at(4) },
          ],
        }),
      ),
    ).toEqual(['done', 'done', 'done', 'rejected', P, P, P, P]);
  });

  it('withdrawn while with the district: withdrawn on the district step', () => {
    const steps = buildTrackSteps(
      row({
        current_stage: 'WITHDRAWN',
        transitions: [
          { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
          { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(2) },
          { from: 'DNO_VERIFIED', to: 'WITHDRAWN', at: at(3) },
        ],
      }),
    );
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'withdrawn', P, P, P, P, P]);
    expect(steps[2].at).toBe(at(3));
  });

  it('withdrawn while returned by the institute: shown on the institute step', () => {
    expect(
      states(
        row({
          current_stage: 'WITHDRAWN',
          transitions: [
            { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
            { from: 'INO_VERIFIED', to: 'DEFECTIVE', at: at(2) },
            { from: 'DEFECTIVE', to: 'WITHDRAWN', at: at(3) },
          ],
        }),
      ).slice(0, 3),
    ).toEqual(['done', 'withdrawn', P]);
  });

  const approved = [
    { from: 'SUBMITTED', to: 'INO_VERIFIED', at: at(1) },
    { from: 'INO_VERIFIED', to: 'DNO_VERIFIED', at: at(2) },
    { from: 'DNO_VERIFIED', to: 'SNO_VERIFIED', at: at(3) },
    { from: 'SNO_VERIFIED', to: 'MINISTRY_APPROVED', at: at(4) },
  ];

  it('approved by the state, with the Ministry: state done, Ministry current', () => {
    const steps = buildTrackSteps(
      row({ current_stage: 'MINISTRY_APPROVED', transitions: approved }),
    );
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'current', P, P, P]);
    expect(steps[3].at).toBe(at(4));
  });

  it('on the Ministry selection run, not yet confirmed: selection is current', () => {
    expect(
      states(
        row({
          current_stage: 'MINISTRY_APPROVED',
          transitions: approved,
          ministry_at: new Date(at(5)),
        }),
      ).slice(4),
    ).toEqual(['done', 'current', P, P]);
  });

  it('selected and sanctioned: payment is current', () => {
    const steps = buildTrackSteps(
      row({
        current_stage: 'MINISTRY_APPROVED',
        transitions: approved,
        ministry_at: new Date(at(5)),
        selected_at: new Date(at(6)),
        sanctioned_at: new Date(at(7)),
      }),
    );
    expect(steps.slice(4).map((s) => s.state)).toEqual(['done', 'done', 'done', 'current']);
    expect(steps[6].at).toBe(at(7));
  });

  it('a later date without the earlier one never skips a step', () => {
    expect(
      states(
        row({
          current_stage: 'MINISTRY_APPROVED',
          transitions: approved,
          sanctioned_at: new Date(at(7)),
        }),
      ).slice(4),
    ).toEqual(['current', P, P, P]);
  });

  it('disbursed: every step done', () => {
    expect(
      states(
        row({
          current_stage: 'DISBURSED',
          transitions: [...approved, { from: 'MINISTRY_APPROVED', to: 'DISBURSED', at: at(9) }],
        }),
      ),
    ).toEqual(['done', 'done', 'done', 'done', 'done', 'done', 'done', 'done']);
  });
});

describe('TrackService / TrackController', () => {
  const service = (rows: unknown[]) => {
    const queryRaw = jest.fn(() => Promise.resolve(rows));
    return { queryRaw, svc: new TrackService({ client: { $queryRaw: queryRaw } } as never) };
  };

  it('returns only the number, year, scheme and steps', async () => {
    const { svc } = service([row()]);
    const dto = await svc.track('VS-2025-26-363F036368');
    expect(Object.keys(dto).sort()).toEqual([
      'academic_year',
      'application_no',
      'scheme_name',
      'steps',
    ]);
  });

  it('an unknown number is 404', async () => {
    const { svc } = service([]);
    await expect(svc.track('VS-2025-26-0000000000')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('the controller upper-cases and trims the number before the lookup', async () => {
    const track = jest.fn(() => Promise.resolve({}));
    const ctrl = new TrackController({ track } as never);
    await ctrl.track(' vs-2025-26-363f036368 ');
    expect(track).toHaveBeenCalledWith('VS-2025-26-363F036368');
  });

  it.each([
    '',
    'VS-2025-26',
    'VS-2025-26-363F03636',
    'VS-2025-26-363F036368X',
    "VS-2025-26-363F03636'",
    'abc',
  ])('a malformed number (%p) is a field error, without a lookup', (bad) => {
    const track = jest.fn();
    const ctrl = new TrackController({ track } as never);
    expect(() => ctrl.track(bad)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(track).not.toHaveBeenCalled();
  });
});
