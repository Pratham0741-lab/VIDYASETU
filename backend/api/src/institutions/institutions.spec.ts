import { InstitutionsService } from './institutions.service';

describe('InstitutionsService.list (GET /institutions)', () => {
  const setup = () => {
    const findMany = jest.fn(() => Promise.resolve([]));
    return {
      findMany,
      service: new InstitutionsService({ client: { institution: { findMany } } } as never),
    };
  };

  it('active institutions only, with the place spelling normalised like registration', async () => {
    const { service, findMany } = setup();
    await service.list({ state: ' jharkhand ', district: 'GUMLA' });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { is_active: true, state: 'Jharkhand', district: 'Gumla' },
        select: { code: true, name: true, state: true, district: true },
      }),
    );
  });

  it('no filter: every active institution; blank filters are ignored', async () => {
    const { service, findMany } = setup();
    await service.list({ state: '', district: '   ' });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { is_active: true } }));
  });
});

describe('InstitutionsService.requireActive', () => {
  const service = (row: unknown) =>
    new InstitutionsService({
      client: { institution: { findFirst: jest.fn(() => Promise.resolve(row)) } },
    } as never);

  it('a blank code is refused without a lookup', async () => {
    await expect(service(null).requireActive('  ')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'institution_code' }],
    });
  });

  it('returns the registry row for a listed code', async () => {
    const row = { code: 'JH-GUM-01', name: 'X', state: 'Jharkhand', district: 'Gumla' };
    await expect(service(row).requireActive('JH-GUM-01')).resolves.toEqual(row);
  });
});
