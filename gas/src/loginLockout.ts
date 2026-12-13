import { ApiError } from '@shared/index.js';
import type { ServiceContext } from './context.js';

const STAFF_LOCKOUT_CACHE_PREFIX = 'staff_login_fail:';
const STUDENT_LOCKOUT_CACHE_PREFIX = 'student_login_fail:';

export interface LoginLockoutPolicy {
  maxFailedAttempts: number;
  lockoutDurationSeconds: number;
  invalidCredentialsMessage: string;
}

interface LockoutEntry {
  count: number;
  lockedUntilMs?: number;
}

export function staffLockoutKey(username: string): string {
  return `${STAFF_LOCKOUT_CACHE_PREFIX}${username.trim()}`;
}

export function studentLockoutKey(studentCode: string): string {
  return `${STUDENT_LOCKOUT_CACHE_PREFIX}${studentCode.trim()}`;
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

export function assertLoginNotLocked(
  ctx: ServiceContext,
  cacheKey: string,
): { previousCount: number; nowMs: number } {
  const nowMs = ctx.clock.now().getTime();
  const lockout = readLockoutEntry(ctx, cacheKey);
  if (lockout?.lockedUntilMs && nowMs < lockout.lockedUntilMs) {
    throw new ApiError(
      'RATE_LIMITED',
      'กรอกรหัสผ่านผิดเกินกำหนด บัญชีถูกล็อกชั่วคราว 15 นาที กรุณาลองใหม่ภายหลัง',
    );
  }
  return {
    previousCount: lockout?.lockedUntilMs ? 0 : (lockout?.count ?? 0),
    nowMs,
  };
}

export function recordFailedLoginAttempt(
  ctx: ServiceContext,
  cacheKey: string,
  previousCount: number,
  nowMs: number,
  policy: LoginLockoutPolicy,
): never {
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
}

export function clearLoginLockout(ctx: ServiceContext, cacheKey: string): void {
  ctx.cache.remove(cacheKey);
}
