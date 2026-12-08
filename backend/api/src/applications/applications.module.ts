import { InstitutionsModule } from '../institutions/institutions.module';
import { Module } from '@nestjs/common';
import { PrivacyModule } from '../privacy/privacy.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { ApplicationDraftsController } from './application-drafts.controller';
import { ApplicationDraftsService } from './application-drafts.service';
import { ApplicationContactsController, ApplicationContactsService } from './application-contacts';
import { ApplicationHistoryController, ApplicationHistoryService } from './application-history';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';

@Module({
  // Phase 17: the submit path checks consent (PrivacyService).
  imports: [WorkflowModule, PrivacyModule, InstitutionsModule],
  // Phase 17.2: GET /applications/:id/history.
  controllers: [
    ApplicationsController,
    ApplicationDraftsController,
    ApplicationHistoryController,
    ApplicationContactsController,
  ],
  providers: [
    ApplicationsService,
    ApplicationDraftsService,
    ApplicationHistoryService,
    ApplicationContactsService,
  ],
})
export class ApplicationsModule {}
