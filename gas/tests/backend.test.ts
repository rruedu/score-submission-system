import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemoryCacheStore, createInMemorySecretStore } from '../src/ports.js';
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

  it('allows an authenticated user to change their password after verifying current password, revoking other sessions while keeping the current session active', () => {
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

    const currentSession = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });
    const otherDeviceSession = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    });

    expect(() =>
      backend.changePassword({
        token: currentSession.token,
        currentPassword: 'wrong-current-password',
        newPassword: 'NewStrongPassword456!',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    expect(() =>
      backend.changePassword({
        token: currentSession.token,
        currentPassword: 'InitialPassword123!',
        newPassword: '123',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    backend.changePassword({
      token: currentSession.token,
      currentPassword: 'InitialPassword123!',
      newPassword: 'NewStrongPassword456!',
    });

    // Current device remains signed in; other device session is revoked immediately
    expect(backend.getSession(currentSession.token).username).toBe('admin');
    expect(() => backend.getSession(otherDeviceSession.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    expect(() =>
      backend.login({ username: 'admin', password: 'InitialPassword123!' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    const nextAuth = backend.login({
      username: 'admin',
      password: 'NewStrongPassword456!',
    });
    expect(nextAuth.account.username).toBe('admin');
  });

  it('rejects expired sessions on read without mutating Sessions outside LockService', () => {
    const rawStore = createInMemorySheetStore();
    let unlockedWrites = 0;
    let inLock = false;
    const guardedStore = {
      ...rawStore,
      withLock<T>(fn: () => T): T {
        inLock = true;
        try {
          return rawStore.withLock(fn);
        } finally {
          inLock = false;
        }
      },
      deleteRows(
        name: Parameters<typeof rawStore.deleteRows>[0],
        predicate: Parameters<typeof rawStore.deleteRows>[1],
      ) {
        if (!inLock) {
          unlockedWrites += 1;
        }
        return rawStore.deleteRows(name, predicate);
      },
    };
    const clock = createTestClock('2026-12-12T10:00:00.000Z');
    const backend = createBackend(
      guardedStore,
      createNodeCryptoProvider(),
      clock,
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

    clock.advanceMinutes(12 * 60 + 1);
    expect(() => backend.getSession(auth.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
    expect(unlockedWrites).toBe(0);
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

  it('enforces 5-attempt 15-minute staff lockout without acquiring LockService on failed logins, and isolates staff vs student namespaces', () => {
    const rawStore = createInMemorySheetStore();
    let lockCalls = 0;
    const trackedStore = {
      ...rawStore,
      withLock<T>(fn: () => T): T {
        lockCalls += 1;
        return rawStore.withLock(fn);
      },
    };
    const clock = createTestClock('2026-12-13T10:00:00.000Z');
    const cache = createInMemoryCacheStore(clock);
    const backend = createBackend(
      trackedStore,
      createNodeCryptoProvider(),
      clock,
      { cache, secrets: createInMemorySecretStore() },
    );

    backend.setupWorkbook({
      initialAdminUsername: 'admin',
      initialAdminPassword: 'InitialPassword123!',
      initialAdminFullName: 'ฝ่ายวิชาการ',
    });
    const adminToken = backend.login({
      username: 'admin',
      password: 'InitialPassword123!',
    }).token;
    backend.createTeacher({
      token: adminToken,
      username: '69001',
      fullName: 'ครูเลขรหัสซ้ำนักเรียน',
      initialPassword: 'TeacherPassword1!',
    });
    const term = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69001',
      fullName: 'นักเรียน รหัสตรงกัน',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });

    const lockCallsBeforeFailures = lockCalls;

    // 4 failed attempts -> INVALID_CREDENTIALS, zero LockService calls
    for (let i = 0; i < 4; i += 1) {
      expect(() =>
        backend.login({ username: '69001', password: 'wrong' }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }
    expect(lockCalls).toBe(lockCallsBeforeFailures);

    // 5th failed attempt -> RATE_LIMITED, still zero LockService calls
    expect(() =>
      backend.login({ username: '69001', password: 'wrong' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));
    expect(lockCalls).toBe(lockCallsBeforeFailures);

    // Correct password is still blocked during 15-minute window
    expect(() =>
      backend.login({ username: '69001', password: 'TeacherPassword1!' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));
    expect(lockCalls).toBe(lockCallsBeforeFailures);

    // Student with identical code '69001' is unaffected by staff lockout
    const studentAuth = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    expect(studentAuth.student.studentCode).toBe('69001');

    // After 15 minutes, staff login succeeds and resets the counter
    clock.advanceMinutes(15);
    const recovered = backend.login({
      username: '69001',
      password: 'TeacherPassword1!',
    });
    expect(recovered.account.username).toBe('69001');
  });
});
