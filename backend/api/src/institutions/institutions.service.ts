import { Injectable } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code.enum';
import { normalizePlaceName } from '../common/place-names';
import { DbContext } from '../database/db-context';

export class InstitutionDto {
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty() state!: string;
  @ApiProperty() district!: string;
}
export class InstitutionsDto {
  @ApiProperty({ type: [InstitutionDto] }) institutions!: InstitutionDto[];
}

/**
 * UI redesign, Stage 0: the institutions an application may name (table
 * institutions, migration 20261207130000). Read only. The list is reference
 * data: code, name, state and district, never anything about people.
 */
@Injectable()
export class InstitutionsService {
  constructor(private readonly db: DbContext) {}

  /** Active institutions, optionally in one state / district (spelling normalised). */
  async list(filter: { state?: string; district?: string }): Promise<InstitutionsDto> {
    const state = normalizePlaceName(filter.state);
    const district = normalizePlaceName(filter.district);
    const rows = await this.db.client.institution.findMany({
      where: {
        is_active: true,
        ...(state ? { state } : {}),
        ...(district ? { district } : {}),
      },
      select: { code: true, name: true, state: true, district: true },
      orderBy: [{ state: 'asc' }, { district: 'asc' }, { name: 'asc' }],
    });
    return { institutions: rows };
  }

  /**
   * The registry entry for a code an application names, or VALIDATION_ERROR on
   * `institution_code` when it is not an active institution. Matched exactly,
   * after trimming (codes come from the dropdown).
   */
  async requireActive(code: string): Promise<InstitutionDto> {
    const trimmed = code.trim();
    const row = trimmed
      ? await this.db.client.institution.findFirst({
          where: { code: trimmed, is_active: true },
          select: { code: true, name: true, state: true, district: true },
        })
      : null;
    if (!row) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, {
        details: [
          {
            field: 'institution_code',
            constraints: {
              isKnownInstitution:
                'institution_code must be one of the listed institutions (choose it from the list)',
            },
          },
        ],
      });
    }
    return row;
  }
}
