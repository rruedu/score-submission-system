import { ApiError } from '@shared/index.js';
import type { ServiceContext } from './context.js';

export type LoginLockoutScope = 'staff' | 'student';

const LOCKOUT_PREFIX_BY_SCOPE: Record<LoginLockoutScope, string> = {
  staff: 'staff_login_fail:',
  student: 'student_login_fail:',
};

export interface LoginLockoutPolicy {
  maxFailedAttempts: number;
  lockoutDurationSeconds: number;
  invalidCredentialsMessage: string;
}

interface LockoutEntry {
  count: number;
  lockedUntilMs?: number;
}

function lockoutKey(scope: LoginLockoutScope, identifier: string): string {
  return `${LOCKOUT_PREFIX_BY_SCOPE[scope]}${identifier.trim()}`;
}

function readLockoutEntry(
  ctx: ServiceContext,
  cacheKey: string,
): LockoutEntry | null {
  const raw = ctx.cache.get(cacheKey);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LockoutEntry>;
    if (typeof parsed.count !== 'number' || !Number.isFinite(parsed.count)) {
      return null;
    }
    return {
      count: parsed.count,
      lockedUntilMs:
        typeof parsed.lockedUntilMs === 'number' &&
        Number.isFinite(parsed.lockedUntilMs)
          ? parsed.lockedUntilMs
          : undefined,
    };
  } catch {
    return null;
  }
}

export function runWithLoginLockout<T>(
  ctx: ServiceContext,
  scope: LoginLockoutScope,
  identifier: string,
  policy: LoginLockoutPolicy,
  attempt: (nowMs: number, rejectCredentials: () => never) => T,
): T {
  const cacheKey = lockoutKey(scope, identifier);
  const nowMs = ctx.clock.now().getTime();
  const lockout = readLockoutEntry(ctx, cacheKey);
  if (lockout?.lockedUntilMs && nowMs < lockout.lockedUntilMs) {
    throw new ApiError(
      'RATE_LIMITED',
      'กรอกรหัสผ่านผิดเกินกำหนด บัญชีถูกล็อกชั่วคราว 15 นาที กรุณาลองใหม่ภายหลัง',
    );
  }

  const previousCount = lockout?.lockedUntilMs ? 0 : (lockout?.count ?? 0);
  const rejectCredentials = (): never => {
    const nextCount = previousCount + 1;
    if (nextCount >= policy.maxFailedAttempts) {
      const lockedUntilMs = nowMs + policy.lockoutDurationSeconds * 1000;
      ctx.cache.put(
        cacheKey,
        JSON.stringify({ count: nextCount, lockedUntilMs }),
        policy.lockoutDurationSeconds,
      );
      throw new ApiError(
        'RATE_LIMITED',
        `กรอกรหัสผ่านผิดครบ ${policy.maxFailedAttempts} ครั้ง บัญชีถูกล็อกชั่วคราว 15 นาที กรุณารอสักครู่แล้วลองใหม่`,
      );
    }

    ctx.cache.put(
      cacheKey,
      JSON.stringify({ count: nextCount }),
      policy.lockoutDurationSeconds,
    );
    throw new ApiError('INVALID_CREDENTIALS', policy.invalidCredentialsMessage);
  };

  const result = attempt(nowMs, rejectCredentials);
  ctx.cache.remove(cacheKey);
  return result;
}

export function clearLoginLockout(
  ctx: ServiceContext,
  scope: LoginLockoutScope,
  identifier: string,
): void {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return;
  }
  ctx.cache.remove(lockoutKey(scope, trimmed));
}
