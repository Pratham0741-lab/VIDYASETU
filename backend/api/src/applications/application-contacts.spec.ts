import type { DbContext } from '../database/db-context';
import { ApplicationContactsService } from './application-contacts';

const APP = '00000000-0000-4000-8000-000000000001';
const office = (name: string) => ({
  name,
  helpdesk_email: `${name.toLowerCase().replace(/\W+/g, '.')}@example.org`,
  helpdesk_phone: '+91 00000 00001',
  helpdesk_hours: 'Mon-Fri, 10:00-17:00',
});

function setup(
  app: Record<string, unknown> | null,
  found: { inst?: boolean; d?: boolean; s?: boolean },
) {
  const nodalOffice = {
    findFirst: jest.fn(({ where }: { where: { level: string } }) =>
      Promise.resolve(
        where.level === 'DISTRICT'
          ? found.d
            ? office('District Office')
            : null
          : found.s
            ? office('State Office')
            : null,
      ),
    ),
  };
  const institution = {
    findFirst: jest.fn(() => Promise.resolve(found.inst ? office('Institute') : null)),
  };
  const client = {
    application: { findFirst: jest.fn(() => Promise.resolve(app)) },
    institution,
    nodalOffice,
  };
  const service = new ApplicationContactsService({ client } as unknown as DbContext);
  return { service, client };
}

const ownApp = {
  id: APP,
  institution_code: 'JH-GUM-01',
  jurisdiction_state: 'jharkhand',
  jurisdiction_district: ' gumla ',
};

describe('ApplicationContactsService (GET /applications/:id/contacts)', () => {
  it('lists the institute, then the district office, then the state office', async () => {
    const { service, client } = setup(ownApp, { inst: true, d: true, s: true });
    const r = await service.contacts(APP);
    expect(r.offices.map((o) => o.level)).toEqual(['INSTITUTE', 'DISTRICT', 'STATE']);
    expect(r.offices[0]).toEqual({ level: 'INSTITUTE', ...office('Institute') });
    // Place names are matched in their normalised spelling.
    expect(client.nodalOffice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          level: 'DISTRICT',
          state: 'Jharkhand',
          district: 'Gumla',
        }),
      }),
    );
  });

  it('leaves out an office that is not on record', async () => {
    const { service } = setup(ownApp, { inst: false, d: true, s: true });
    expect((await service.contacts(APP)).offices.map((o) => o.level)).toEqual([
      'DISTRICT',
      'STATE',
    ]);
  });

  it('never looks up a district office without a district', async () => {
    const { service, client } = setup(
      { ...ownApp, jurisdiction_district: null },
      { inst: true, d: true, s: true },
    );
    expect((await service.contacts(APP)).offices.map((o) => o.level)).toEqual([
      'INSTITUTE',
      'STATE',
    ]);
    expect(client.nodalOffice.findFirst).toHaveBeenCalledTimes(1);
  });

  it('an application the caller cannot see (RLS) is 404', async () => {
    const { service } = setup(null, {});
    await expect(service.contacts(APP)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
