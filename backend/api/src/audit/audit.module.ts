import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditEventsService } from './audit-events';
import { AuditService } from './audit.service';

/** Phase 13A: audit chain verification. */
@Module({
  controllers: [AuditController],
  providers: [AuditService, AuditEventsService],
  exports: [AuditService],
})
export class AuditModule {}
