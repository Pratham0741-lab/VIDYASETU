import { Injectable } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';
import { DbContext } from '../database/db-context';

export const TRACK_STEPS = [
  'SUBMITTED',
  'INSTITUTE',
  'DISTRICT',
  'STATE',
  'MINISTRY',
  'SELECTED',
  'SANCTIONED',
  'PAID',
] as const;
export type TrackStepKey = (typeof TRACK_STEPS)[number];
export type TrackStepState = 'done' | 'current' | 'pending' | 'returned' | 'rejected' | 'withdrawn';

/** Application numbers as issued: VS-<academic year>-<10 hex digits>. */
export const APPLICATION_NO_PATTERN = /^VS-\d{4}-\d{2}-[0-9A-F]{10}$/;

export class TrackStepDto {
  @ApiProperty({ enum: TRACK_STEPS }) key!: TrackStepKey;
  @ApiProperty({ enum: ['done', 'current', 'pending', 'returned', 'rejected', 'withdrawn'] })
  state!: TrackStepState;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'When the step was completed (done), or when it was returned / not approved / withdrawn.',
  })
  at!: string | null;
}

export class TrackDto {
  @ApiProperty({ example: 'VS-2025-26-363F036368' }) application_no!: string;
  @ApiProperty({ example: '2025-26' }) academic_year!: string;
  @ApiProperty() scheme_name!: string;
  @ApiProperty({ type: [TrackStepDto], description: 'The eight steps in order.' })
  steps!: TrackStepDto[];
}

interface TrackRow {
  application_no: string;
  academic_year: string;
  scheme_name: string;
  current_stage: string;
  submitted_at: Date;
  stage_entered_at: Date;
  transitions: Array<{ from: string; to: string; at: string }>;
  ministry_at: Date | null;
  selected_at: Date | null;
  sanctioned_at: Date | null;
  paid_at: Date | null;
}

/**
 * Workflow stage -> the last timeline step completed while in it. An officer
 * acts IN a stage (INO_VERIFIED is "with the institute officer") and moves
 * the application on, so reaching DNO_VERIFIED completes "Institute
 * verified", and so on; MINISTRY_APPROVED (forwarded by the state) completes
 * "State approved".
 */
const STEP_FOR_STAGE: Record<string, number> = {
  SUBMITTED: 0,
  INO_VERIFIED: 0,
  DNO_VERIFIED: 1,
  SNO_VERIFIED: 2,
  MINISTRY_APPROVED: 3,
};

/**
 * Builds the public timeline from the facts application_public_track()
 * returns. Steps up to the last one completed are done; a DEFECTIVE,
 * REJECTED or WITHDRAWN application shows that outcome on the step of the
 * office that had it (for a withdrawal from DEFECTIVE: the office that
 * returned it); otherwise the next step is current. After the state:
 * Ministry approval (the selection run placed it), confirmed selection,
 * sanction order and payment, each only in order.
 */
export function buildTrackSteps(row: TrackRow): TrackStepDto[] {
  const iso = (d: Date | string | null | undefined) =>
    d == null ? null : new Date(d).toISOString();
  // The latest time each stage was reached (a returned application is verified again).
  const reached = new Map<string, string>();
  for (const t of row.transitions) reached.set(t.to, t.at);
  const doneAt: Array<string | null> = [
    iso(row.submitted_at),
    iso(reached.get('DNO_VERIFIED')),
    iso(reached.get('SNO_VERIFIED')),
    iso(reached.get('MINISTRY_APPROVED')),
    iso(row.ministry_at),
    iso(row.selected_at),
    iso(row.sanctioned_at),
    iso(row.paid_at),
  ];

  let lastDone: number;
  let outcome: { state: 'returned' | 'rejected' | 'withdrawn'; at: string | null } | null = null;
  const stage = row.current_stage;
  const OUTCOME = { DEFECTIVE: 'returned', REJECTED: 'rejected', WITHDRAWN: 'withdrawn' } as const;
  if (stage === 'DEFECTIVE' || stage === 'REJECTED' || stage === 'WITHDRAWN') {
    const back = [...row.transitions].reverse();
    const intoIdx = back.findIndex((t) => t.to === stage);
    const into = intoIdx >= 0 ? back[intoIdx] : undefined;
    let from = into?.from ?? 'SUBMITTED';
    if (from === 'DEFECTIVE') {
      // Withdrawn while returned: progress stops at the stage that flagged it.
      from = back.slice(intoIdx + 1).find((t) => t.to === 'DEFECTIVE')?.from ?? 'SUBMITTED';
    }
    lastDone = STEP_FOR_STAGE[from] ?? 0;
    outcome = { state: OUTCOME[stage], at: iso(into?.at ?? row.stage_entered_at) };
  } else if (stage === 'DISBURSED') {
    lastDone = 7;
  } else {
    lastDone = STEP_FOR_STAGE[stage] ?? 0;
    if (lastDone === 3) {
      // With the Ministry: its selection run, confirmed selection, sanction order, payment, in order.
      for (const i of [4, 5, 6, 7]) {
        if (doneAt[i] && lastDone === i - 1) lastDone = i;
      }
    }
  }

  return TRACK_STEPS.map((key, i) => {
    if (i <= lastDone) return { key, state: 'done', at: doneAt[i] ?? null };
    if (i === lastDone + 1) {
      if (outcome) return { key, state: outcome.state, at: outcome.at };
      return { key, state: 'current', at: null };
    }
    return { key, state: 'pending', at: null };
  });
}

/**
 * Public "track your application": progress only, through the SECURITY
 * DEFINER function application_public_track() (migration 20261208090000),
 * which returns no personal data. Unknown numbers are 404.
 */
@Injectable()
export class TrackService {
  constructor(private readonly db: DbContext) {}

  async track(applicationNo: string): Promise<TrackDto> {
    const rows = await this.db.client.$queryRaw<TrackRow[]>`
      SELECT * FROM application_public_track(${applicationNo})`;
    const row = rows[0];
    if (!row) throw new AppError(ErrorCode.NOT_FOUND);
    return {
      application_no: row.application_no,
      academic_year: row.academic_year,
      scheme_name: row.scheme_name,
      steps: buildTrackSteps(row),
    };
  }
}
