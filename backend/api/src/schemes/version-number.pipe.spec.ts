import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { validateSync } from 'class-validator';
import { AppError } from '../common/errors/app-error';
import { CreateDraftDto } from './scheme-authoring.dto';
import { SchemeAuthoringController } from './scheme-authoring.controller';
import { SchemesController } from './schemes.controller';
import { MAX_VERSION_NO, VersionNumberPipe } from './version-number.pipe';

describe('VersionNumberPipe (M77)', () => {
  const pipe = new VersionNumberPipe();

  it.each([
    ['1', 1],
    ['007', 7],
    [String(MAX_VERSION_NO), MAX_VERSION_NO],
  ])('accepts %s', (value, expected) => {
    expect(pipe.transform(value)).toBe(expected);
  });

  it.each(['0', '-1', '1.5', '1e3', '', ' 1', 'abc', '2147483648', '99999999999', '9'.repeat(400)])(
    'refuses %p with a 400 that names the field',
    (value) => {
      let thrown: unknown;
      try {
        pipe.transform(value);
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeInstanceOf(AppError);
      expect(thrown).toMatchObject({
        code: 'VALIDATION_ERROR',
        status: 400,
        details: [{ field: 'version' }],
      });
    },
  );

  it('guards every :version parameter of both scheme controllers', () => {
    let seen = 0;
    for (const controller of [SchemeAuthoringController, SchemesController]) {
      for (const method of Object.getOwnPropertyNames(controller.prototype)) {
        const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, method) ?? {}) as Record<
          string,
          { data?: unknown; pipes: unknown[] }
        >;
        for (const arg of Object.values(args).filter((a) => a.data === 'version')) {
          expect([method, arg.pipes]).toEqual([method, [VersionNumberPipe]]);
          seen += 1;
        }
      }
    }
    expect(seen).toBe(8);
  });

  it('based_on_version has the same upper limit', () => {
    const issues = (n: number) =>
      validateSync(Object.assign(new CreateDraftDto(), { based_on_version: n })).length;
    expect([issues(MAX_VERSION_NO), issues(MAX_VERSION_NO + 1)]).toEqual([0, 1]);
  });
});
