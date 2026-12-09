import { Controller, Get, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { AppRole } from '../auth/roles';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';
import { normalizePlaceName } from '../common/place-names';
import { RateLimit } from '../common/throttle/rate-limit';
import { DbContext } from '../database/db-context';

export const OFFICE_LEVELS = ['INSTITUTE', 'DISTRICT', 'STATE'] as const;
export type OfficeLevel = (typeof OFFICE_LEVELS)[number];

/** One verifying office and its helpdesk. Never an officer's own name or contact. */
export class OfficeContactDto {
  @ApiProperty({ enum: OFFICE_LEVELS }) level!: OfficeLevel;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) helpdesk_email!: string | null;
  @ApiProperty({ type: String, nullable: true }) helpdesk_phone!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Mon-Fri, 10:00-17:00' })
  helpdesk_hours!: string | null;
}

export class ApplicationContactsDto {
  @ApiProperty({ format: 'uuid' }) application_id!: string;
  @ApiProperty({
    type: [OfficeContactDto],
    description:
      'Institute first, then the district office, then the state office. An office not on record is left out.',
  })
  offices!: OfficeContactDto[];
}

const HELPDESK = {
  name: true,
  helpdesk_email: true,
  helpdesk_phone: true,
  helpdesk_hours: true,
} as const;

/**
 * UI Stage 2: the offices verifying an application, with their helpdesk
 * contacts (institutions.helpdesk_*, nodal_offices; migration
 * 20261208110000). The application is read under the caller's RLS, so an
 * applicant gets only their own (anything else is 404). Office reference
 * data only: officer identities never appear.
 */
@Injectable()
export class ApplicationContactsService {
  constructor(private readonly db: DbContext) {}

  async contacts(applicationId: string): Promise<ApplicationContactsDto> {
    const client = this.db.client;
    const app = await client.application.findFirst({
      where: { id: applicationId },
      select: {
        id: true,
        institution_code: true,
        jurisdiction_state: true,
        jurisdiction_district: true,
      },
    });
    if (!app) throw new AppError(ErrorCode.NOT_FOUND);

    const state = normalizePlaceName(app.jurisdiction_state);
    const district = normalizePlaceName(app.jurisdiction_district);
    const [institute, districtOffice, stateOffice] = await Promise.all([
      app.institution_code
        ? client.institution.findFirst({
            where: { code: app.institution_code, is_active: true },
            select: HELPDESK,
          })
        : null,
      state && district
        ? client.nodalOffice.findFirst({
            where: { level: 'DISTRICT', state, district, is_active: true },
            select: HELPDESK,
          })
        : null,
      state
        ? client.nodalOffice.findFirst({
            where: { level: 'STATE', state, district: '', is_active: true },
            select: HELPDESK,
          })
        : null,
    ]);

    const offices: OfficeContactDto[] = [];
    const add = (level: OfficeLevel, row: typeof institute) => {
      if (row) offices.push({ level, ...row });
    };
    add('INSTITUTE', institute);
    add('DISTRICT', districtOffice);
    add('STATE', stateOffice);
    return { application_id: app.id, offices };
  }
}

@ApiTags('applications')
@ApiBearerAuth()
@Controller('api/v1/applications')
export class ApplicationContactsController {
  constructor(private readonly contactsService: ApplicationContactsService) {}

  @Get(':id/contacts')
  @Roles(AppRole.APPLICANT)
  @RateLimit('READ')
  @ApiOperation({
    summary:
      'The offices verifying the applicant’s own application (institute, district, state) and their helpdesk contacts.',
  })
  @ApiOkResponse({ type: ApplicationContactsDto })
  contacts(@Param('id', new ParseUUIDPipe()) id: string): Promise<ApplicationContactsDto> {
    return this.contactsService.contacts(id);
  }
}
