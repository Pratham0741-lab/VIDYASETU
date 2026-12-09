import { AuthService } from './auth.service';
import type { RegisterDto } from './dto';

jest.mock('./password', () => ({
  ...jest.requireActual<Record<string, unknown>>('./password'),
  hashPassword: jest.fn(() => Promise.resolve('hash')),
}));

function setup() {
  const tx = {
    account: { create: jest.fn(() => Promise.resolve({ id: 'acc-1' })) },
    applicant: { create: jest.fn(() => Promise.resolve({ id: 'app-1' })) },
    $executeRaw: jest.fn(() => Promise.resolve(1)),
  };
  const prisma = { $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  const config = { languages: { supported: ['en', 'hi'] } };
  const service = new AuthService(prisma as never, {} as never, config as never, {} as never);
  return { service, tx };
}

const base: RegisterDto = {
  email: 'asha.munda@example.org',
  password: 'a-long-enough-password-1',
  first_name: 'Asha',
  last_name: 'Munda',
  category: 'ST',
  domicile_state: 'Jharkhand',
  domicile_district: 'Gumla',
  caste_cert_number: 'ST-1',
  annual_income: '185000.00',
  bank_account: 'SBIN0001234:30012345678',
};

describe('registration: district from the controlled list (FINISH_LINE_AUDIT H2)', () => {
  it.each(['gumla', 'Gumla ', 'GUMLA', ' gUMla'])('"%s" is stored as Gumla', async (typed) => {
    const { service, tx } = setup();
    await service.register({ ...base, domicile_state: ' jharkhand', domicile_district: typed });
    expect(tx.applicant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ domicile_state: 'Jharkhand', domicile_district: 'Gumla' }),
      }),
    );
  });

  it('a district is required', async () => {
    const { service, tx } = setup();
    await expect(service.register({ ...base, domicile_district: '  ' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'domicile_district', constraints: { required: expect.any(String) } }],
    });
    expect(tx.account.create).not.toHaveBeenCalled();
  });

  it('a Jharkhand district must be one of the 24', async () => {
    const { service, tx } = setup();
    await expect(service.register({ ...base, domicile_district: 'Gumlaa' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'domicile_district', constraints: { isDistrictOfState: expect.any(String) } },
      ],
    });
    expect(tx.account.create).not.toHaveBeenCalled();
  });
});
