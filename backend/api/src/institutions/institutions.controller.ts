import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/decorators';
import { InstitutionsDto, InstitutionsService } from './institutions.service';

/** Public, read only: the institutions offered on the application form. */
@ApiTags('institutions')
@Controller('api/v1/institutions')
export class InstitutionsController {
  constructor(private readonly institutions: InstitutionsService) {}

  @Get()
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ auth: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Active institutions, filtered by state and district. Public.' })
  @ApiQuery({ name: 'state', required: false })
  @ApiQuery({ name: 'district', required: false })
  @ApiOkResponse({ type: InstitutionsDto })
  list(
    @Query('state') state?: string,
    @Query('district') district?: string,
  ): Promise<InstitutionsDto> {
    return this.institutions.list({
      state: typeof state === 'string' ? state.slice(0, 100) : undefined,
      district: typeof district === 'string' ? district.slice(0, 100) : undefined,
    });
  }
}
