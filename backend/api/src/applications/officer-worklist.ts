import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Actor } from '../auth/actor';
import { CurrentActor, Roles } from '../auth/decorators';
import { REVIEWER_ROLES } from '../auth/roles';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';
import { RateLimit } from '../common/throttle/rate-limit';
import { DbContext } from '../database/db-context';
import { HOLDING_STATUSES } from '../fraud/holding';
import { statesActionableBy } from '../workflow/engine';
import {
  STAGES,
  VIDYASETU_WORKFLOW,
  type Principal,
  type Stage,
} from '../workflow/vidyasetu-workflow';
import { UNASSIGNED_VIEWERS } from '../workflow/workflow.service';

/**
 * Officer worklist (UI Stage 3): counts for the dashboard and a filtered,
 * paged application list. Read only, under the caller's RLS: an officer
 * counts and lists exactly the rows GET /applications already lets them see,
 * with no PII. Operational counts are not suppressed (unlike analytics): they
 * describe the officer's own work, row by row visible to them anyway.
 */

/** A fraud flag still under review (not dismissed). */
const LIVE_FLAG = { status: { not: 'FALSE_POSITIVE' } } satisfies Prisma.FraudFlagWhereInput;
/** A HIGH flag holds its application (the fraud hold guard's rule). */
const HOLDING_FLAG = {
  severity: 'HIGH',
  status: { in: [...HOLDING_STATUSES] },
} satisfies Prisma.FraudFlagWhereInput;
/** Stages where an application can still be unassigned (before the district has acted). */
const UNASSIGNABLE_STAGES = ['SUBMITTED', 'INO_VERIFIED', 'DNO_VERIFIED', 'DEFECTIVE'] as const;

export const UNASSIGNED_KINDS = ['district', 'institution'] as const;
export type UnassignedKind = (typeof UNASSIGNED_KINDS)[number];

export class WorklistQueryDto {
  @ApiPropertyOptional({ description: 'Scheme code, e.g. NFST' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  scheme?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) district?: string;

  @ApiPropertyOptional({ description: 'Institution code' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  institution?: string;

  @ApiPropertyOptional({
    description: `One stage or several, comma-separated: ${STAGES.join(', ')}`,
    example: 'DNO_VERIFIED,SNO_VERIFIED',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(new RegExp(`^(${STAGES.join('|')})(,(${STAGES.join('|')}))*$`))
  stage?: string;

  @ApiPropertyOptional({ enum: ['true'], description: 'Only applications with a live fraud flag' })
  @IsOptional()
  @IsIn(['true'])
  flagged?: 'true';

  @ApiPropertyOptional({ enum: ['true'], description: 'Only applications held by a HIGH flag' })
  @IsOptional()
  @IsIn(['true'])
  held?: 'true';

  @ApiPropertyOptional({
    enum: ['true'],
    description: 'Only the stages the caller acts in (the queue)',
  })
  @IsOptional()
  @IsIn(['true'])
  actionable?: 'true';

  @ApiPropertyOptional({ enum: UNASSIGNED_KINDS, description: 'State officer and Ministry only' })
  @IsOptional()
  @IsIn([...UNASSIGNED_KINDS])
  unassigned?: UnassignedKind;

  @ApiPropertyOptional({ description: 'Part of an application number' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9-]*$/)
  q?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page_size?: number;
}

const ROW_SELECT = {
  id: true,
  application_no: true,
  academic_year: true,
  current_stage: true,
  status: true,
  jurisdiction_state: true,
  jurisdiction_district: true,
  institution_code: true,
  institution_name: true,
  submitted_at: true,
  stage_entered_at: true,
  stage_due_at: true,
  needs_eligibility_review: true,
  unassigned_district_at: true,
  unassigned_institution_at: true,
  scheme: { select: { code: true, name: true } },
  fraud_flags: { where: LIVE_FLAG, select: { severity: true, status: true } },
} satisfies Prisma.ApplicationSelect;

type Row = Prisma.ApplicationGetPayload<{ select: typeof ROW_SELECT }>;

export interface WorklistItem extends Omit<Row, 'scheme' | 'fraud_flags'> {
  scheme_code: string;
  scheme_name: string;
  open_flags: number;
  held: boolean;
}

export interface WorklistPage {
  total: number;
  page: number;
  page_size: number;
  items: WorklistItem[];
}

export interface WorklistSummary {
  role: string;
  /** Stages the caller acts in, and how many applications wait there. */
  actionable_stages: string[];
  actionable: number;
  by_stage: Record<string, number>;
  flagged: number;
  held: number;
  /** State officer and Ministry only. */
  unassigned_district?: number;
  unassigned_institution?: number;
}

@Injectable()
export class OfficerWorklistService {
  constructor(private readonly db: DbContext) {}

  private actionableStages(actor: Actor): Stage[] {
    return statesActionableBy(VIDYASETU_WORKFLOW, actor.role as Principal);
  }

  /** Ids of visible applications that are unassigned (same SQL as the state queue, no limit). */
  private async unassignedIds(kind: UnassignedKind): Promise<string[]> {
    const rows =
      kind === 'district'
        ? await this.db.client.$queryRaw<Array<{ id: string }>>`
            SELECT a.id FROM applications a
             WHERE a.current_stage IN (${Prisma.join([...UNASSIGNABLE_STAGES])})
               AND district_reviewers_available(a.jurisdiction_state, a.jurisdiction_district) IS NOT TRUE`
        : await this.db.client.$queryRaw<Array<{ id: string }>>`
            SELECT a.id FROM applications a
             WHERE a.current_stage IN (${Prisma.join([...UNASSIGNABLE_STAGES])})
               AND district_reviewers_available(a.jurisdiction_state, a.jurisdiction_district) IS TRUE
               AND institution_reviewer_available(a.jurisdiction_state, a.jurisdiction_district, a.institution_code) IS NOT TRUE`;
    return rows.map((r) => r.id);
  }

  async summary(actor: Actor): Promise<WorklistSummary> {
    const stages = this.actionableStages(actor);
    const app = this.db.client.application;
    const [grouped, flagged, held] = await Promise.all([
      app.groupBy({ by: ['current_stage'], _count: { _all: true } }),
      app.count({ where: { fraud_flags: { some: LIVE_FLAG } } }),
      app.count({ where: { fraud_flags: { some: HOLDING_FLAG } } }),
    ]);
    const by_stage: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const g of grouped) by_stage[g.current_stage] = g._count._all;
    const out: WorklistSummary = {
      role: actor.role,
      actionable_stages: stages,
      actionable: stages.reduce((n, s) => n + (by_stage[s] ?? 0), 0),
      by_stage,
      flagged,
      held,
    };
    if (UNASSIGNED_VIEWERS.has(actor.role)) {
      out.unassigned_district = (await this.unassignedIds('district')).length;
      out.unassigned_institution = (await this.unassignedIds('institution')).length;
    }
    return out;
  }

  async list(actor: Actor, query: WorklistQueryDto): Promise<WorklistPage> {
    if (query.unassigned && !UNASSIGNED_VIEWERS.has(actor.role))
      throw new AppError(ErrorCode.FORBIDDEN);
    const page = query.page ?? 1;
    const pageSize = query.page_size ?? 25;
    const and: Prisma.ApplicationWhereInput[] = [];
    if (query.scheme) and.push({ scheme: { code: query.scheme } });
    if (query.district)
      and.push({ jurisdiction_district: { equals: query.district, mode: 'insensitive' } });
    if (query.institution) and.push({ institution_code: query.institution });
    if (query.stage) and.push({ current_stage: { in: query.stage.split(',') } });
    if (query.actionable === 'true')
      and.push({ current_stage: { in: this.actionableStages(actor) } });
    if (query.flagged === 'true') and.push({ fraud_flags: { some: LIVE_FLAG } });
    if (query.held === 'true') and.push({ fraud_flags: { some: HOLDING_FLAG } });
    if (query.q) and.push({ application_no: { contains: query.q, mode: 'insensitive' } });
    if (query.unassigned) and.push({ id: { in: await this.unassignedIds(query.unassigned) } });
    const where: Prisma.ApplicationWhereInput = and.length ? { AND: and } : {};
    const app = this.db.client.application;
    const [total, rows] = await Promise.all([
      app.count({ where }),
      app.findMany({
        where,
        select: ROW_SELECT,
        orderBy: [{ submitted_at: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      total,
      page,
      page_size: pageSize,
      items: rows.map(({ scheme, fraud_flags, ...r }) => ({
        ...r,
        scheme_code: scheme.code,
        scheme_name: scheme.name,
        open_flags: fraud_flags.length,
        held: fraud_flags.some(
          (f) =>
            f.severity === 'HIGH' && (HOLDING_STATUSES as readonly string[]).includes(f.status),
        ),
      })),
    };
  }
}

@ApiTags('officer')
@ApiBearerAuth()
@Controller('api/v1/officer')
export class OfficerWorklistController {
  constructor(private readonly worklist: OfficerWorklistService) {}

  @Get('summary')
  @Roles(...REVIEWER_ROLES)
  @RateLimit('READ')
  @ApiOperation({
    summary:
      'Dashboard counts in the caller’s jurisdiction: per stage, the caller’s queue, flagged, held and (state and Ministry) unassigned.',
  })
  summary(@CurrentActor() actor: Actor): Promise<WorklistSummary> {
    return this.worklist.summary(actor);
  }

  @Get('applications')
  @Roles(...REVIEWER_ROLES)
  @RateLimit('SEARCH')
  @ApiOperation({
    summary:
      'Applications in the caller’s jurisdiction with filters, search by application number and pages. No personal data.',
  })
  list(@CurrentActor() actor: Actor, @Query() query: WorklistQueryDto): Promise<WorklistPage> {
    return this.worklist.list(actor, query);
  }
}
