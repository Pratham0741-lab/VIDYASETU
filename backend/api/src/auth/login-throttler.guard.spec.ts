import { ExecutionContext, HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfigService } from '../config/app-config.service';
import { emailOf, LoginThrottlerGuard } from './login-throttler.guard';

/** A minimal HTTP execution context for one login request. */
function loginContext(email: string, ip: string): ExecutionContext {
  const req = { ip, body: { email }, headers: {} };
  const res = { header: jest.fn(), setHeader: jest.fn() };
  const handler = function login(): void {};
  class AuthControllerStub {}
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => AuthControllerStub,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
}

async function makeGuard(limit = 5, ipLimit = 30): Promise<LoginThrottlerGuard> {
  const config = { authThrottle: { limit, ttlMs: 60_000, ipLimit } } as AppConfigService;
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'auth', limit: 5, ttl: 60_000 }] })],
    providers: [LoginThrottlerGuard, { provide: AppConfigService, useValue: config }],
  }).compile();
  const guard = moduleRef.get(LoginThrottlerGuard);
  await guard.onModuleInit();
  return guard;
}

async function attempt(guard: LoginThrottlerGuard, email: string, ip: string): Promise<number> {
  try {
    await guard.canActivate(loginContext(email, ip));
    return 200;
  } catch (err) {
    if (err instanceof HttpException) return err.getStatus();
    throw err;
  }
}

describe('LoginThrottlerGuard (sign-in limit per e-mail + IP)', () => {
  it('normalises the e-mail it keys on', () => {
    expect(emailOf({ body: { email: '  Judge@Example.org ' } })).toBe('judge@example.org');
    expect(emailOf({ body: {} })).toBe('');
  });

  it('lets seven different people behind one IP each try to sign in', async () => {
    const guard = await makeGuard();
    const results: number[] = [];
    for (let i = 1; i <= 7; i++)
      results.push(await attempt(guard, `judge${i}@example.org`, '172.18.0.1'));
    expect(results).toEqual([200, 200, 200, 200, 200, 200, 200]);
  });

  it('still limits repeated attempts on one e-mail address (any letter case)', async () => {
    const guard = await makeGuard();
    const results: number[] = [];
    for (let i = 0; i < 6; i++) {
      results.push(
        await attempt(guard, i % 2 ? 'Victim@Example.org' : 'victim@example.org', '10.0.0.9'),
      );
    }
    expect(results).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('caps one IP across many e-mail addresses (password spraying)', async () => {
    const guard = await makeGuard(5, 10);
    const results: number[] = [];
    for (let i = 0; i < 11; i++)
      results.push(await attempt(guard, `spray${i}@example.org`, '10.0.0.7'));
    expect(results.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(results[10]).toBe(429);
    // A different client is unaffected.
    expect(await attempt(guard, 'spray0@example.org', '10.0.0.8')).toBe(200);
  });
});
