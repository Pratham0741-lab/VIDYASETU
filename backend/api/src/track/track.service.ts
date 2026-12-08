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
export type TrackStepState = 'done' | 'current' | 'pending' | 'returned' | 'rejected';

/** Application numbers as issued: VS-<academic year>-<10 hex digits>. */
export const APPLICATION_NO_PATTERN = /^VS-\d{4}-\d{2}-[0-9A-F]{10}$/;

export class TrackStepDto {
  @ApiProperty({ enum: TRACK_STEPS }) key!: TrackStepKey;
  @ApiProperty({ enum: ['done', 'current', 'pending', 'returned', 'rejected'] })
  state!: TrackStepState;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the step was completed (done), or when it was returned / not approved.',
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
  selected_at: Date | null;
  sanctioned_at: Date | null;
  paid_at: Date | null;
}

/** Workflow stage -> the timeline step it completes. */
const STEP_FOR_STAGE: Record<string, number> = {
  SUBMITTED: 0,
  INO_VERIFIED: 1,
  DNO_VERIFIED: 2,
  SNO_VERIFIED: 3,
  MINISTRY_APPROVED: 4,
};

/**
 * Builds the public timeline from the facts application_public_track()
 * returns. Steps up to the last one reached are done; a DEFECTIVE or
 * REJECTED application shows that outcome on the step after the stage it
 * left (the stage that flagged it); otherwise the next step is current.
 * Selection, sanction and payment count only after Ministry approval.
 */
export function buildTrackSteps(row: TrackRow): TrackStepDto[] {
  const iso = (d: Date | string | null | undefined) =>
    d == null ? null : new Date(d).toISOString();
  // The latest time each stage was reached (a returned application is verified again).
  const reached = new Map<string, string>();
  for (const t of row.transitions) reached.set(t.to, t.at);
  const doneAt: Array<string | null> = [
    iso(row.submitted_at),
    iso(reached.get('INO_VERIFIED')),
    iso(reached.get('DNO_VERIFIED')),
    iso(reached.get('SNO_VERIFIED')),
    iso(reached.get('MINISTRY_APPROVED')),
    iso(row.selected_at),
    iso(row.sanctioned_at),
    iso(row.paid_at),
  ];

  let lastDone: number;
  let outcome: { state: 'returned' | 'rejected'; at: string | null } | null = null;
  const stage = row.current_stage;
  if (stage === 'DEFECTIVE' || stage === 'REJECTED') {
    const into = [...row.transitions].reverse().find((t) => t.to === stage);
    lastDone = STEP_FOR_STAGE[into?.from ?? 'SUBMITTED'] ?? 0;
    outcome = {
      state: stage === 'DEFECTIVE' ? 'returned' : 'rejected',
      at: iso(into?.at ?? row.stage_entered_at),
    };
  } else if (stage === 'DISBURSED') {
    lastDone = 7;
  } else {
    lastDone = STEP_FOR_STAGE[stage] ?? 0;
    if (lastDone === 4) {
      // After Ministry approval: confirmed selection, sanction order, payment, in order.
      for (const i of [5, 6, 7]) {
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
