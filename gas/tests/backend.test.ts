import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { handleAction } from '../src/router.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

describe('workbook setup and authentication', () => {
  it('initializes all workbook tabs idempotently and provisions the initial Admin who can log in', () => {
    const store = createInMemorySheetStore();
    const backend = createBackend(
      store,
      createNodeCryptoProvider(),
      createTestClock(),
    );

    const firstSetup = backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });

    expect(firstSetup.adminCreated).toBe(true);
    expect(store.listSheets()).toEqual([
      'Users',
      'Terms',
      'PeriodControls',
      'Students',
      'TeachingAssignments',
      'Scores',
      'Sessions',
      'AuditLogs',
      'Settings',
      'TeacherSignatures',
      'RoomAdvisors',
    ]);

    const secondSetup = backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'DifferentPassword999!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });
    expect(secondSetup.adminCreated).toBe(false);

    const auth = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });
    expect(auth.account.username).toBe('admin');
    expect(auth.account.fullName).toBe('ฝ่ายวิชาการ');
    expect(auth.account.role).toBe('admin');
    expect(auth.token.length).toBeGreaterThan(16);
  });

  it('rejects invalid credentials and disabled accounts on login without leaking status on wrong password', () => {
    const store = createInMemorySheetStore();
    const backend = createBackend(
      store,
      createNodeCryptoProvider(),
      createTestClock(),
    );
    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });

    expect(() =>
      backend.login({ username: 'admin', password: 'wrong-password' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    expect(() =>
      backend.login({ username: 'unknown', password: 'InitialPassword123!' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    store.updateRows(
      'Users',
      (row) => row.username === 'admin',
      (row) => ({ ...row, status: 'disabled' }),
    );

    expect(() =>
      backend.login({ username: 'admin', password: 'wrong-password' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    expect(() =>
      backend.login({ username: 'admin', password: 'InitialPassword123!' }),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DISABLED' }));
  });

  it('resolves valid sessions, rejects expired sessions, and invalidates sessions on logout', () => {
    const store = createInMemorySheetStore();
    const clock = createTestClock('2026-12-12T10:00:00.000Z');
    const backend = createBackend(store, createNodeCryptoProvider(), clock);
    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });

    const auth = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });

    expect(backend.getSession(auth.token)).toEqual({
      id: auth.account.id,
      username: 'admin',
      fullName: 'ฝ่ายวิชาการ',
      role: 'admin',
    });

    expect(() => backend.getSession('non-existent-token')).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    backend.logout(auth.token);
    expect(() => backend.getSession(auth.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    const auth2 = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });
    clock.advanceMinutes(12 * 60 + 1);
    expect(() => backend.getSession(auth2.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
  });

  it('allows an authenticated user to change their password after verifying current password', () => {
    const store = createInMemorySheetStore();
    const backend = createBackend(
      store,
      createNodeCryptoProvider(),
      createTestClock(),
    );
    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });

    const auth = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });

    expect(() =>
      backend.changePassword({
        token: auth.token,
        currentPassword: 'wrong-current-password',
        newPassword: 'NewStrongPassword456!',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    expect(() =>
      backend.changePassword({
        token: auth.token,
        currentPassword: 'InitialPassword123!',
        newPassword: '123',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    backend.changePassword({
      token: auth.token,
      currentPassword: 'InitialPassword123!',
      newPassword: 'NewStrongPassword456!',
    });

    expect(() =>
      backend.login({ username: 'admin', password: 'InitialPassword123!' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    const nextAuth = backend.login({
      username: 'admin',
      password: 'NewStrongPassword456!',
    });
    expect(nextAuth.account.username).toBe('admin');
  });

  it('routes JSON action envelopes and maps ApiError codes without leaking internals', () => {
    const store = createInMemorySheetStore();
    const backend = createBackend(
      store,
      createNodeCryptoProvider(),
      createTestClock(),
    );
    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });

    const badLogin = handleAction(backend, {
      action: 'login',
      payload: { username: 'admin', password: 'bad' },
    });
    expect(badLogin).toEqual({
      ok: false,
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
      },
    });

    const goodLogin = handleAction(backend, {
      action: 'login',
      payload: { username: 'admin', password: 'InitialPassword123!' },
    });
    expect(goodLogin.ok).toBe(true);
  });
});
