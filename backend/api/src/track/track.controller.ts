import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../auth/decorators';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';
import { APPLICATION_NO_PATTERN, TrackDto, TrackService } from './track.service';

/** Public: an application's progress by its number (no personal data). */
@ApiTags('track')
@Controller('api/v1/track')
export class TrackController {
  constructor(private readonly trackService: TrackService) {}

  @Get(':application_no')
  @Public()
  @UseGuards(ThrottlerGuard)
  // Stricter than the other public reads: a number is the only key.
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Track an application by number: the eight progress steps and their dates. Public; no personal data.',
  })
  @ApiParam({ name: 'application_no', example: 'VS-2025-26-363F036368' })
  @ApiOkResponse({ type: TrackDto })
  track(@Param('application_no') applicationNo: string): Promise<TrackDto> {
    const no = String(applicationNo ?? '')
      .trim()
      .toUpperCase();
    if (!APPLICATION_NO_PATTERN.test(no)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, {
        details: [
          {
            field: 'application_no',
            constraints: {
              isApplicationNo: 'application_no must look like VS-2025-26-1A2B3C4D5E',
            },
          },
        ],
      });
    }
    return this.trackService.track(no);
  }
}
