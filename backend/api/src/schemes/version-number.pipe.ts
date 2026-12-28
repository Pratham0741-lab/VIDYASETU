import { Injectable, PipeTransform } from '@nestjs/common';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';

/** `scheme_versions.version_no` is a PostgreSQL INTEGER; Prisma fails beyond it. */
export const MAX_VERSION_NO = 2_147_483_647;

/**
 * The `:version` path parameter: a whole number from 1 to MAX_VERSION_NO.
 * Anything else is a 400 that names the field, before the database is asked
 * (KNOWN_LIMITATIONS M77: ParseIntPipe let larger numbers through to a 500).
 */
@Injectable()
export class VersionNumberPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const version = /^\d+$/.test(value) ? Number(value) : NaN;
    if (!(version >= 1 && version <= MAX_VERSION_NO)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, {
        details: [
          {
            field: 'version',
            constraints: {
              versionNumber: `version must be a whole number from 1 to ${MAX_VERSION_NO}`,
            },
          },
        ],
      });
    }
    return version;
  }
}
