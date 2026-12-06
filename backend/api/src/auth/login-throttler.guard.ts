import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { AppConfigService } from '../config/app-config.service';

/** Lower-cased, trimmed e-mail from the request body, or '' when absent. */
export function emailOf(req: Record<string, unknown>): string {
  const body = req.body as { email?: unknown } | undefined;
  return typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
}

function ipOf(req: Record<string, unknown>): string {
  return typeof req.ip === 'string' ? req.ip : 'unknown';
}

/**
 * Sign-in and registration limits (AUTH_THROTTLE_*):
 * - per e-mail address + client IP: AUTH_THROTTLE_LIMIT per window, so
 *   guessing one account's password is slow, while other people behind the
 *   same proxy (judges on one Funnel, a college NAT) are not locked out;
 * - per client IP across all e-mail addresses: AUTH_THROTTLE_IP_LIMIT per
 *   window, so one client cannot spray passwords over many accounts.
 * Counters are in memory (single api instance; see AuthModule).
 */
@Injectable()
export class LoginThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: AppConfigService,
  ) {
    super(options, storage, reflector);
  }

  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    return Promise.resolve(`login:${emailOf(req)}:${ipOf(req)}`);
  }

  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const { limit, ttlMs, ipLimit } = this.config.authThrottle;
    const { context, throttler } = props;
    const { req } = this.getRequestResponse(context);
    const name = throttler.name ?? 'default';
    const ipKey = this.generateKey(context, `login-ip:${ipOf(req)}`, `${name}-ip`);
    const ipRecord = await this.storageService.increment(
      ipKey,
      ttlMs,
      ipLimit,
      ttlMs,
      `${name}-ip`,
    );
    if (ipRecord.isBlocked) {
      await this.throwThrottlingException(context, {
        limit: ipLimit,
        ttl: ttlMs,
        key: ipKey,
        tracker: `login-ip:${ipOf(req)}`,
        totalHits: ipRecord.totalHits,
        timeToExpire: ipRecord.timeToExpire,
        isBlocked: true,
        timeToBlockExpire: ipRecord.timeToBlockExpire,
      });
    }
    return super.handleRequest({
      ...props,
      limit,
      ttl: ttlMs,
      blockDuration: ttlMs,
      getTracker: (r: Record<string, unknown>) => this.getTracker(r),
    });
  }
}
