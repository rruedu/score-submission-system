import { describe, expect, it } from 'vitest';
import type { ServiceContext } from '../src/context.js';
import { clearLoginLockout, runWithLoginLockout } from '../src/loginLockout.js';
import {
  mintPasswordCredential,
  timingSafeEqualStrings,
  verifyPasswordCredential,
} from '../src/passwordCredentials.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
} from '../src/ports.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function createTestContext() {
  const clock = createTestClock('2026-12-13T10:00:00.000Z');
  const ctx: ServiceContext = {
    store: createInMemorySheetStore(),
    crypto: createNodeCryptoProvider(),
    clock,
    cache: createInMemoryCacheStore(clock),
    secrets: createInMemorySecretStore(),
  };
  return { ctx, clock };
}

describe('Unified passwordCredentials and collapsed loginLockout guard', () => {
  it('compares strings safely and mints/verifies salted credentials consistently', () => {
    const crypto = createNodeCryptoProvider();
    expect(timingSafeEqualStrings('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualStrings('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqualStrings('abc', 'abcd')).toBe(false);

    const cred = mintPasswordCredential(crypto, 'SecretPass!1');
    expect(cred.salt).toHaveLength(32);
    expect(cred.passwordHash).toHaveLength(64);
    expect(verifyPasswordCredential(crypto, cred, 'SecretPass!1')).toBe(true);
    expect(verifyPasswordCredential(crypto, cred, 'WrongPass!1')).toBe(false);
    expect(verifyPasswordCredential(crypto, undefined, 'SecretPass!1')).toBe(
      false,
    );
    expect(
      verifyPasswordCredential(
        crypto,
        { salt: '', passwordHash: '' },
        'SecretPass!1',
      ),
    ).toBe(false);
  });

  it('enforces isolated staff/student lockouts, clears on success or reset, and propagates thrown errors without counting failures', () => {
    const { ctx, clock } = createTestContext();
    const policy = {
      maxFailedAttempts: 3,
      lockoutDurationSeconds: 900,
      invalidCredentialsMessage: 'invalid',
    };

    // Thrown domain error inside attempt propagates without recording a failure
    expect(() =>
      runWithLoginLockout(ctx, 'student', '69001', policy, () => {
        throw new Error('ACCOUNT_DISABLED_SIM');
      }),
    ).toThrow('ACCOUNT_DISABLED_SIM');

    // 2 failed attempts -> INVALID_CREDENTIALS
    for (let i = 0; i < 2; i += 1) {
      expect(() =>
        runWithLoginLockout(
          ctx,
          'staff',
          'teacher1',
          policy,
          (_nowMs, reject) => reject(),
        ),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }

    // 3rd failed attempt -> RATE_LIMITED
    expect(() =>
      runWithLoginLockout(
        ctx,
        'staff',
        'teacher1',
        policy,
        (_nowMs, reject) => reject(),
      ),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    // Student scope with identical identifier is completely unaffected
    expect(
      runWithLoginLockout(ctx, 'student', 'teacher1', policy, () => 'student-ok'),
    ).toBe('student-ok');

    // Locked staff attempt fails before calling attempt callback
    let callbackInvoked = false;
    expect(() =>
      runWithLoginLockout(ctx, 'staff', 'teacher1', policy, () => {
        callbackInvoked = true;
        return 'unreachable';
      }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));
    expect(callbackInvoked).toBe(false);

    // Explicit clearLoginLockout lifts the lock immediately
    clearLoginLockout(ctx, 'staff', 'teacher1');
    expect(
      runWithLoginLockout(ctx, 'staff', 'teacher1', policy, () => 'recovered'),
    ).toBe('recovered');

    // Lock again and verify natural expiry after 15 minutes
    for (let i = 0; i < 3; i += 1) {
      expect(() =>
        runWithLoginLockout(
          ctx,
          'staff',
          'teacher1',
          policy,
          (_nowMs, reject) => reject(),
        ),
      ).toThrow();
    }
    clock.advanceMinutes(15);
    expect(
      runWithLoginLockout(ctx, 'staff', 'teacher1', policy, () => 'expired-ok'),
    ).toBe('expired-ok');
  });
});
