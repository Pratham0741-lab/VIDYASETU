import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { AppRole } from '../auth/roles';
import { RateLimit } from '../common/throttle/rate-limit';
import { AuditEventsQueryDto, AuditEventsService } from './audit-events';
import { AuditService } from './audit.service';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('api/v1/audit')
export class AuditController {
  constructor(
    private readonly audit: AuditService,
    private readonly auditEvents: AuditEventsService,
  ) {}

  /** SUPER_ADMIN and the read-only AUDITOR. Same logic as scripts/verify-audit-chain.ts. */
  @Get('verify')
  @Roles(AppRole.SUPER_ADMIN, AppRole.AUDITOR)
  @ApiOperation({
    summary:
      'Verify the audit chain: recompute every hash, check sequence and links, and check the legacy checkpoint.',
  })
  verify() {
    return this.audit.verify();
  }

  /** UI Stage 4: the activity list beside the integrity check. No row data, no ids of people. */
  @Get('events')
  @Roles(AppRole.SUPER_ADMIN, AppRole.AUDITOR)
  @RateLimit('SEARCH')
  @ApiOperation({
    summary:
      'Audit activity, newest first: time, record kind, action, actor role and a status-only detail. Read only.',
  })
  events(@Query() query: AuditEventsQueryDto) {
    return this.auditEvents.list(query);
  }
}
