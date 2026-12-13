import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
} from '../src/ports.js';
import { handleAction } from '../src/router.js';
import {
  createInMemorySheetStore,
  type SheetName,
  type SheetStore,
} from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function createTrackedStore() {
  const inner = createInMemorySheetStore();
  let lockCalls = 0;
  let writeCalls = 0;

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      lockCalls += 1;
      return inner.withLock(fn);
    },
    ensureSheet(name, headers) {
      inner.ensureSheet(name, headers);
    },
    listSheets() {
      return inner.listSheets();
    },
    getRows(name) {
      return inner.getRows(name);
    },
    getRowsOrEmpty(name) {
      return inner.getRowsOrEmpty(name);
    },
    appendRows(name, rows) {
      if (rows.length > 0) writeCalls += 1;
      inner.appendRows(name, rows);
    },
    updateRows(name, predicate, updater) {
      const updated = inner.updateRows(name, predicate, updater);
      if (updated > 0) writeCalls += 1;
      return updated;
    },
    upsertRows(name, keyFields, entries, options) {
      if (entries.length > 0) writeCalls += 1;
      inner.upsertRows(name, keyFields, entries, options);
    },
    deleteRows(name, predicate) {
      const deleted = inner.deleteRows(name, predicate);
      if (deleted > 0) writeCalls += 1;
      return deleted;
    },
  };

  return {
    store,
    getLockCalls: () => lockCalls,
    getWriteCalls: () => writeCalls,
    hasSheet: (name: SheetName) => inner.listSheets().includes(name),
  };
}

function setupSchoolWithStudents() {
  const tracked = createTrackedStore();
  const clock = createTestClock('2026-12-13T10:00:00.000Z');
  const cache = createInMemoryCacheStore(clock);
  const secrets = createInMemorySecretStore();
  const backend = createBackend(
    tracked.store,
    createNodeCryptoProvider(),
    clock,
    { cache, secrets },
  );

  backend.setupWorkbook({
    initialAdminUsername: 'admin',
    initialAdminPassword: 'AdminPassword1!',
    initialAdminFullName: 'ฝ่ายวิชาการ',
  });
  const adminToken = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  }).token;
  backend.createTeacher({
    token: adminToken,
    username: 'teacher1',
    fullName: 'ครูสมศรี',
    initialPassword: 'Teacher123!',
  });
  const teacherToken = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;

  const term1 = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });

  const activeStudent = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69002',
    fullName: 'เด็กหญิงมานี ลาออก',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'withdrawn',
  });

  return {
    tracked,
    clock,
    cache,
    backend,
    adminToken,
    teacherToken,
    term1,
    activeStudent,
  };
}

describe('CacheStore, SecretStore, and HMAC ports', () => {
  it('expires CacheStore entries according to Clock TTL and supports removal', () => {
    const clock = createTestClock('2026-12-13T10:00:00.000Z');
    const cache = createInMemoryCacheStore(clock);

    cache.put('k1', 'v1', 60);
    expect(cache.get('k1')).toBe('v1');

    clock.advanceMinutes(1);
    expect(cache.get('k1')).toBeNull();

    cache.put('k2', 'v2', 300);
    cache.remove('k2');
    expect(cache.get('k2')).toBeNull();
  });

  it('provisions signing secret lazily once and produces deterministic HMAC-SHA256 hex', () => {
    const secrets = createInMemorySecretStore();
    const crypto = createNodeCryptoProvider();
    let calls = 0;

    const s1 = secrets.getOrCreateSigningSecret(() => {
      calls += 1;
      return crypto.randomHex(32);
    });
    const s2 = secrets.getOrCreateSigningSecret(() => {
      calls += 1;
      return crypto.randomHex(32);
    });

    expect(calls).toBe(1);
    expect(s1).toBe(s2);
    expect(s1).toHaveLength(64);

    const macA = crypto.hmacSha256Hex(s1, 'hello');
    const macB = crypto.hmacSha256Hex(s1, 'hello');
    const macC = crypto.hmacSha256Hex(s1, 'world');
    expect(macA).toHaveLength(64);
    expect(macA).toBe(macB);
    expect(macA).not.toBe(macC);
  });
});

describe('Student Portal authentication, first-login change, lockout, and isolation', () => {
  it('allows initial login with student_code lock-free without creating StudentAccounts, enforces must_change_password scope, and issues active token after change', () => {
    const { tracked, backend, term1 } = setupSchoolWithStudents();

    expect(tracked.hasSheet('StudentAccounts')).toBe(false);
    const locksBefore = tracked.getLockCalls();
    const writesBefore = tracked.getWriteCalls();

    const firstLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });

    // Lock-free and zero Google Sheets writes
    expect(tracked.getLockCalls()).toBe(locksBefore);
    expect(tracked.getWriteCalls()).toBe(writesBefore);
    expect(tracked.hasSheet('StudentAccounts')).toBe(false);

    expect(firstLogin.student).toEqual({
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      termId: term1.id,
      termDisplayLabel: '1/2569',
      scope: 'must_change_password',
    });
    expect(firstLogin.expiresAt).toBe('2026-12-13T12:00:00.000Z');

    // must_change_password token cannot access studentGetSession
    expect(() => backend.studentGetSession(firstLogin.token)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );

    // Password validation rules: >= 6 chars and cannot match student_code
    expect(() =>
      backend.studentChangePassword({
        token: firstLogin.token,
        newPassword: '12345',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.studentChangePassword({
        token: firstLogin.token,
        newPassword: '69001',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.studentChangePassword({
        token: firstLogin.token,
        newPassword: ' 69001 ',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // StudentAccounts still not created on rejected attempts
    expect(tracked.hasSheet('StudentAccounts')).toBe(false);

    // Valid first-login password change lazily creates StudentAccounts and returns active token
    const activated = backend.studentChangePassword({
      token: firstLogin.token,
      newPassword: 'MySecret99',
    });

    expect(tracked.hasSheet('StudentAccounts')).toBe(true);
    expect(activated.student.scope).toBe('active');
    expect(activated.token).not.toBe(firstLogin.token);

    // Old must_change_password token is now invalidated
    expect(() =>
      backend.studentChangePassword({
        token: firstLogin.token,
        newPassword: 'AnotherSecret99',
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    // Active session works lock-free
    const locksBeforeSession = tracked.getLockCalls();
    const session = backend.studentGetSession(activated.token);
    expect(tracked.getLockCalls()).toBe(locksBeforeSession);
    expect(session.scope).toBe('active');
    expect(session.studentCode).toBe('69001');

    // Initial password student_code no longer works once custom password is set
    expect(() =>
      backend.studentLogin({
        studentCode: '69001',
        password: '69001',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
  });

  it('persists custom passwords across Academic Terms, supports voluntary password change invalidating older tokens, and expires tokens after 2 hours', () => {
    const { tracked, clock, backend, adminToken, term1 } =
      setupSchoolWithStudents();

    const firstLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const active1 = backend.studentChangePassword({
      token: firstLogin.token,
      newPassword: 'MySecret99',
    });

    // Advance to a new Active Academic Term and copy active students
    const term2 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    backend.copyStudentsFromTerm({
      token: adminToken,
      sourceTermId: term1.id,
      targetTermId: term2.id,
    });

    // Student signs in on term 2 using existing custom password (lock-free, straight to active)
    const locksBefore = tracked.getLockCalls();
    const term2Login = backend.studentLogin({
      studentCode: '69001',
      password: 'MySecret99',
    });
    expect(tracked.getLockCalls()).toBe(locksBefore);
    expect(term2Login.student.scope).toBe('active');
    expect(term2Login.student.termId).toBe(term2.id);
    expect(term2Login.student.termDisplayLabel).toBe('2/2569');

    // Voluntary change requires correct currentPassword
    expect(() =>
      backend.studentChangePassword({
        token: term2Login.token,
        currentPassword: 'WrongCurrent',
        newPassword: 'UpdatedPass88',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    expect(() =>
      backend.studentChangePassword({
        token: term2Login.token,
        newPassword: 'UpdatedPass88',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    // Valid voluntary password change invalidates older active tokens immediately
    const active2 = backend.studentChangePassword({
      token: term2Login.token,
      currentPassword: 'MySecret99',
      newPassword: 'UpdatedPass88',
    });
    expect(active2.student.scope).toBe('active');

    expect(() => backend.studentGetSession(term2Login.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
    expect(() => backend.studentGetSession(active1.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
    expect(backend.studentGetSession(active2.token).studentCode).toBe('69001');

    // Tampered token rejected
    expect(() =>
      backend.studentGetSession(`${active2.token}tampered`),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    // 2-hour TTL expiry
    clock.advanceMinutes(119);
    expect(backend.studentGetSession(active2.token).studentCode).toBe('69001');

    clock.advanceMinutes(1);
    expect(() => backend.studentGetSession(active2.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
  });

  it('denies withdrawn students and students absent from the current Active Academic Term (alumni)', () => {
    const { backend, adminToken, term1, activeStudent } =
      setupSchoolWithStudents();

    // Withdrawn student in current active term cannot log in
    expect(() =>
      backend.studentLogin({
        studentCode: '69002',
        password: '69002',
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DISABLED' }));

    // Unknown student code gets INVALID_CREDENTIALS
    expect(() =>
      backend.studentLogin({
        studentCode: '99999',
        password: '99999',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    // Active student logs in and activates account, then gets withdrawn -> existing token rejected
    const init = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const activeSession = backend.studentChangePassword({
      token: init.token,
      newPassword: 'MySecret99',
    });

    backend.upsertStudent({
      token: adminToken,
      studentId: activeStudent.id,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'withdrawn',
    });
    expect(() => backend.studentGetSession(activeSession.token)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DISABLED' }),
    );

    // Re-activate in term1, then move to term2 without copying 69001 -> alumni denied
    backend.upsertStudent({
      token: adminToken,
      studentId: activeStudent.id,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });

    expect(() =>
      backend.studentLogin({
        studentCode: '69001',
        password: 'MySecret99',
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DISABLED' }));
  });

  it('locks login for 15 minutes after 5 consecutive failures in CacheStore without sheet writes, and resets counter on success', () => {
    const { tracked, clock, backend } = setupSchoolWithStudents();

    const locksBefore = tracked.getLockCalls();
    const writesBefore = tracked.getWriteCalls();

    // 3 failures followed by a successful login resets counter
    for (let i = 0; i < 3; i += 1) {
      expect(() =>
        backend.studentLogin({ studentCode: '69001', password: 'wrong' }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }
    const okLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    expect(okLogin.student.studentCode).toBe('69001');

    // 4 consecutive failures -> INVALID_CREDENTIALS
    for (let i = 0; i < 4; i += 1) {
      expect(() =>
        backend.studentLogin({ studentCode: '69001', password: 'wrong' }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }

    // 5th consecutive failure -> RATE_LIMITED lockout
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: 'wrong' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    // Even the correct password is blocked during lockout
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: '69001' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    // Zero locks and zero sheet writes across all failure/lockout attempts
    expect(tracked.getLockCalls()).toBe(locksBefore);
    expect(tracked.getWriteCalls()).toBe(writesBefore);

    // After 14 minutes still locked
    clock.advanceMinutes(14);
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: '69001' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    // At 15 minutes lockout expires and login succeeds
    clock.advanceMinutes(1);
    const unlockedLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    expect(unlockedLogin.student.studentCode).toBe('69001');
  });

  it('enforces strict cross-portal token isolation between Teacher/Admin and Student actions', () => {
    const { backend, adminToken, teacherToken, term1 } =
      setupSchoolWithStudents();

    const firstLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const activeStudent = backend.studentChangePassword({
      token: firstLogin.token,
      newPassword: 'MySecret99',
    });

    // Teacher and Admin tokens rejected by Student actions via router
    for (const teacherOrAdminToken of [adminToken, teacherToken]) {
      const sessRes = handleAction(backend, {
        action: 'studentGetSession',
        payload: { token: teacherOrAdminToken },
      });
      expect(sessRes.ok).toBe(false);
      if (!sessRes.ok) {
        expect(sessRes.error.code).toBe('UNAUTHORIZED');
      }

      const pwdRes = handleAction(backend, {
        action: 'studentChangePassword',
        payload: { token: teacherOrAdminToken, newPassword: 'NewPassword1' },
      });
      expect(pwdRes.ok).toBe(false);
      if (!pwdRes.ok) {
        expect(pwdRes.error.code).toBe('UNAUTHORIZED');
      }
    }

    // Student tokens rejected by Teacher/Admin actions via router
    for (const studentToken of [firstLogin.token, activeStudent.token]) {
      const accountSessRes = handleAction(backend, {
        action: 'getSession',
        payload: { token: studentToken },
      });
      expect(accountSessRes.ok).toBe(false);
      if (!accountSessRes.ok) {
        expect(accountSessRes.error.code).toBe('UNAUTHORIZED');
      }

      const termsRes = handleAction(backend, {
        action: 'listTerms',
        payload: { token: studentToken },
      });
      expect(termsRes.ok).toBe(false);
      if (!termsRes.ok) {
        expect(termsRes.error.code).toBe('UNAUTHORIZED');
      }

      const releaseRes = handleAction(backend, {
        action: 'setGradingPeriodRelease',
        payload: {
          token: studentToken,
          termId: term1.id,
          periodKey: 'pre_midterm',
          released: true,
        },
      });
      expect(releaseRes.ok).toBe(false);
      if (!releaseRes.ok) {
        expect(releaseRes.error.code).toBe('UNAUTHORIZED');
      }
    }
  });
});
