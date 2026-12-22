import type { Actor } from '../auth/actor';
import { DOMAIN_EVENTS, type RenewalStatusChangedEvent } from '../events/domain-events';
import { renewalIntents } from '../notifications/notification-intents';
import { render } from '../notifications/templates';
import { nextRenewal } from './policies';
import { RenewalService } from './renewal.service';

const officer = { accountId: 'acc-o', officerId: 'off-1', role: 'INSTITUTE_NODAL_OFFICER' };
const student = { accountId: 'acc-s', officerId: null, role: 'APPLICANT' };
const report = { passed_previous_year: true, progress_report: 'Two chapters are complete.' };

/** One renewal in memory; `count` is what the guarded UPDATE matches. */
function setup(status: string, count = 1) {
  const row: Record<string, unknown> = {
    id: 'r1',
    parent_application_id: 'app-1',
    academic_year: '2026-27',
    verification_status: status,
  };
  const updateMany = jest.fn((q: { data: Record<string, unknown> }) => {
    if (count === 1) Object.assign(row, q.data);
    return Promise.resolve({ count });
  });
  const app = {
    id: 'app-1',
    application_no: 'VS-2025-26-X',
    applicant_id: 'applicant-1',
    jurisdiction_state: 'Jharkhand',
    jurisdiction_district: 'Gumla',
    institution_code: 'JH-GUM-02',
    scheme_version: { scheme: { code: 'NFST' } },
  };
  const db = {
    client: {
      renewal: { findFirst: () => Promise.resolve({ ...row }), updateMany },
      application: { findFirst: () => Promise.resolve(app) },
    },
  };
  const record = jest.fn();
  const service = new RenewalService(
    db as never,
    {} as never,
    { record } as never,
    {
      postSelection: { renewalReturnDays: 15 },
    } as never,
  );
  return { service, updateMany, record, row };
}
const as = (a: object) => a as Actor;

describe('sending a renewal report back and sending it again', () => {
  it('the institute returns a waiting report with its reason, and the student is told', async () => {
    const { service, updateMany, record, row } = setup('PENDING');
    await service.sendBack(as(officer), 'r1', 'Name the chapters you finished.');
    expect(row).toMatchObject({
      verification_status: 'RETURNED',
      returned_by_officer_id: 'off-1',
      return_remarks: 'Name the chapters you finished.',
    });
    const due = row.return_due_at as Date;
    expect(due.getTime() - (row.returned_at as Date).getTime()).toBe(15 * 86_400_000);
    expect(updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'r1', verification_status: 'PENDING' },
    });
    expect(record).toHaveBeenCalledWith(
      DOMAIN_EVENTS.RENEWAL_STATUS_CHANGED,
      expect.objectContaining({
        status: 'RETURNED',
        previous_status: 'PENDING',
        reason: 'Name the chapters you finished.',
        due_at: due.toISOString(),
      }),
    );
  });

  it('the student sends it again: same row, back to the institute, old marks cleared', async () => {
    const { service, record, row } = setup('RETURNED');
    row.return_remarks = 'Name the chapters you finished.';
    await service.resubmit(as(student), 'r1', report);
    expect(row).toMatchObject({
      ...report,
      verification_status: 'PENDING',
      percentage_obtained: null,
      academic_year: '2026-27',
      return_remarks: 'Name the chapters you finished.',
    });
    expect(row.resubmitted_at).toBeInstanceOf(Date);
    expect(record.mock.calls[0][1]).toMatchObject({ status: 'PENDING', reason: null });
  });

  it('a missed date closes nothing: an overdue report can still be sent', async () => {
    const { service, row } = setup('RETURNED');
    row.return_due_at = new Date('2020-01-01T00:00:00Z');
    await service.resubmit(as(student), 'r1', report);
    expect(row.verification_status).toBe('PENDING');
  });

  it.each(['RETURNED', 'ENDORSED', 'APPROVED', 'DISCONTINUED'])(
    'a report at %s cannot be returned',
    async (status) => {
      const { service, updateMany, record } = setup(status);
      await expect(service.sendBack(as(officer), 'r1', 'A long reason.')).rejects.toMatchObject({
        details: { reason: 'not_pending', status },
      });
      expect(updateMany).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    },
  );

  it.each(['PENDING', 'ENDORSED', 'APPROVED', 'DISCONTINUED'])(
    'a report at %s cannot be sent again, and a returned one cannot be confirmed',
    async (status) => {
      await expect(setup(status).service.resubmit(as(student), 'r1', report)).rejects.toMatchObject(
        { details: { reason: 'not_returned', status } },
      );
      await expect(
        setup('RETURNED').service.endorse(as(officer), 'r1', undefined),
      ).rejects.toMatchObject({ details: { reason: 'not_pending' } });
    },
  );

  it('the second of two officers acting at once is refused, and nobody is told twice', async () => {
    const { service, record } = setup('PENDING', 0);
    await expect(service.endorse(as(officer), 'r1', undefined)).rejects.toMatchObject({
      details: { reason: 'renewal_changed' },
    });
    expect(record).not.toHaveBeenCalled();
  });

  it('no new renewal opens while one is returned', () => {
    const rows = [
      { verification_status: 'RETURNED', academic_year: '2026-27', year_advanced_to: null },
    ];
    const app = { academic_year: '2025-26', course_year: 2 };
    expect(nextRenewal(app, rows, true, new Date('2026-12-22T00:00:00Z'))).toMatchObject({
      can_submit: false,
      blocked_reason: 'IN_PROGRESS',
    });
  });
});

describe('who is told about a renewal', () => {
  const event = (status: RenewalStatusChangedEvent['status']): RenewalStatusChangedEvent => ({
    application_id: 'app-1',
    application_no: 'VS-2025-26-X',
    applicant_id: 'applicant-1',
    jurisdiction_state: 'Jharkhand',
    jurisdiction_district: 'Gumla',
    institution_code: 'JH-GUM-02',
    renewal_id: 'r1',
    academic_year: '2026-27',
    previous_status: null,
    status,
    reason: null,
    due_at: null,
    actor: { type: 'SYSTEM', role: 'SYSTEM', account_id: null, officer_id: null },
    occurred_at: '2026-12-22T00:00:00.000Z',
  });

  it.each([
    ['PENDING', 'renewal.sent', 'officer.renewal_sent', 'INSTITUTE_NODAL_OFFICER'],
    ['ENDORSED', 'renewal.endorsed', 'officer.renewal_endorsed', 'MINISTRY_OFFICER'],
  ] as const)('%s: the student, and the officer who acts next', (status, mine, theirs, role) => {
    const [a, b, ...rest] = renewalIntents(event(status));
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ template_key: mine, audience: { applicant_id: 'applicant-1' } });
    expect(b).toMatchObject({
      template_key: theirs,
      audience: { kind: 'OFFICERS', roles: [role], institution_code: 'JH-GUM-02' },
    });
  });

  it('a return names the day to answer by, as the calendar in India shows it', () => {
    const [n] = renewalIntents({ ...event('RETURNED'), due_at: '2027-01-05T20:00:00.000Z' });
    expect(n.params).toMatchObject({ due_on: '2027-01-06' });
    for (const locale of ['en', 'hi'])
      expect(render(n.template_key, n.params, { forStorage: true, locale }).body).toContain(
        '2027-01-06',
      );
  });

  it.each([
    ['RETURNED', 'renewal.returned'],
    ['APPROVED', 'renewal.approved'],
    ['DISCONTINUED', 'renewal.discontinued'],
  ] as const)('%s: only the student, by SMS too', (status, key) => {
    const intents = renewalIntents(event(status));
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ template_key: key, channels: ['IN_APP', 'EMAIL', 'SMS'] });
  });
});
