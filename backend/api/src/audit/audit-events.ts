import { Injectable } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DbContext } from '../database/db-context';

/**
 * Audit activity list (UI Stage 4), read only, for SUPER_ADMIN and AUDITOR
 * (the roles that may already run GET /audit/verify). It never returns
 * row_data, ip_address, hash_input or any actor id: only when, which kind of
 * record, which action, the actor's role and type, the chain position and the
 * record hash. A small "detail" is taken from row_data through an allowlist
 * of status-like keys whose values must look like an enum code (one word of letters, digits and underscores),
 * so no names, numbers or free text can leak. The hash chain is not touched.
 */

export const AUDIT_ACTIONS = ['INSERT', 'UPDATE', 'DELETE'] as const;
/** row_data keys copied into "detail" when their value is an enum-like code. */
export const DETAIL_KEYS = [
  'from_stage',
  'to_stage',
  'trigger_action',
  'current_stage',
  'stage',
  'status',
  'verification_status',
  'intake_status',
  'selection_status',
  'severity',
  'flag_type',
  'decision',
  'document_type',
] as const;
/** A code such as INO_VERIFIED or income_certificate: one word, no spaces, no digits first. */
const ENUM_CODE = /^[A-Za-z][A-Za-z0-9_]{1,39}$/;

export class AuditEventsQueryDto {
  @ApiPropertyOptional({ description: 'From this date (inclusive), YYYY-MM-DD' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @MaxLength(10)
  from?: string;

  @ApiPropertyOptional({ description: 'Up to this date (inclusive), YYYY-MM-DD' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @MaxLength(10)
  to?: string;

  @ApiPropertyOptional({ description: 'Record kind (table name), e.g. workflow_transitions' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z_]{2,60}$/)
  area?: string;

  @ApiPropertyOptional({ enum: AUDIT_ACTIONS })
  @IsOptional()
  @IsIn([...AUDIT_ACTIONS])
  action?: (typeof AUDIT_ACTIONS)[number];

  @ApiPropertyOptional({ description: 'Actor role code, e.g. DISTRICT_NODAL_OFFICER' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z_]{2,40}$/)
  actor_role?: string;

  @ApiPropertyOptional({ description: 'Part of an application number' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9-]{1,40}$/)
  application_no?: string;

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

export interface AuditEventItem {
  seq: string | null;
  created_at: string;
  area: string;
  action: string;
  actor_type: string | null;
  actor_role: string | null;
  application_id: string | null;
  application_no: string | null;
  detail: Record<string, string>;
  record_hash: string;
}

export interface AuditEventsPage {
  total: number;
  page: number;
  page_size: number;
  areas: string[];
  items: AuditEventItem[];
}

interface Row {
  seq: string | null;
  created_at: Date;
  table_name: string;
  action: string;
  actor_type: string | null;
  actor_role: string | null;
  application_id: string | null;
  application_no: string | null;
  detail: Record<string, unknown> | null;
  record_hash: string;
}

/** Keep only allowlisted keys whose values are enum-like codes. */
export function safeDetail(raw: Record<string, unknown> | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const key of DETAIL_KEYS) {
    const v = raw[key];
    if (typeof v === 'string' && ENUM_CODE.test(v)) out[key] = v;
  }
  return out;
}

@Injectable()
export class AuditEventsService {
  constructor(private readonly db: DbContext) {}

  async list(q: AuditEventsQueryDto): Promise<AuditEventsPage> {
    const page = q.page ?? 1;
    const pageSize = q.page_size ?? 25;
    const client = this.db.client;
    await client.$executeRaw`SET TRANSACTION READ ONLY`;

    // The application a row belongs to: the row itself, or its application_id column.
    const appIdExpr = Prisma.sql`(CASE WHEN a.table_name = 'applications' THEN a.record_id::text
      ELSE a.row_data->>'application_id' END)`;

    const where: Prisma.Sql[] = [Prisma.sql`a.action IN ('INSERT','UPDATE','DELETE')`];
    if (q.from) where.push(Prisma.sql`a.created_at >= ${q.from}::date`);
    if (q.to) where.push(Prisma.sql`a.created_at < (${q.to}::date + 1)`);
    if (q.area) where.push(Prisma.sql`a.table_name = ${q.area}`);
    if (q.action) where.push(Prisma.sql`a.action = ${q.action}`);
    if (q.actor_role) where.push(Prisma.sql`a.actor_role = ${q.actor_role}`);
    if (q.application_no) {
      where.push(Prisma.sql`${appIdExpr} IN (
        SELECT ap.id::text FROM applications ap WHERE ap.application_no ILIKE ${'%' + q.application_no + '%'})`);
    }
    const cond = Prisma.join(where, ' AND ');
    const detailSql = Prisma.raw(
      `jsonb_build_object(${DETAIL_KEYS.map((k) => `'${k}', a.row_data->'${k}'`).join(', ')})`,
    );

    // One transaction: run the reads one after another.
    const countRows = await client.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT count(*)::bigint AS n FROM audit_logs a WHERE ${cond}`;
    const rows = await client.$queryRaw<Row[]>`
        SELECT a.seq::text AS seq, a.created_at, a.table_name, a.action, a.actor_type, a.actor_role,
               ap.id::text AS application_id, ap.application_no,
               ${detailSql} AS detail,
               a.record_hash
        FROM audit_logs a
        LEFT JOIN applications ap ON ap.id::text = ${appIdExpr}
        WHERE ${cond}
        ORDER BY a.created_at DESC, a.seq DESC NULLS LAST
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
    const areaRows = await client.$queryRaw<Array<{ table_name: string }>>`
        SELECT DISTINCT table_name FROM audit_logs WHERE action IN ('INSERT','UPDATE','DELETE') ORDER BY 1`;

    return {
      total: Number(countRows[0]?.n ?? 0),
      page,
      page_size: pageSize,
      areas: areaRows.map((r) => r.table_name),
      items: rows.map((r) => ({
        seq: r.seq,
        created_at: r.created_at.toISOString(),
        area: r.table_name,
        action: r.action,
        actor_type: r.actor_type,
        actor_role: r.actor_role,
        application_id: r.application_id,
        application_no: r.application_no,
        detail: safeDetail(r.detail),
        record_hash: r.record_hash,
      })),
    };
  }
}
