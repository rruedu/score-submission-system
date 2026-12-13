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
  const readCounts = new Map<SheetName, number>();

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      lockCalls += 1;
      return inner.withLock(fn);
    },
    ensureSheet: (name, headers) => inner.ensureSheet(name, headers),
    listSheets: () => inner.listSheets(),
    getRows(name) {
      readCounts.set(name, (readCounts.get(name) ?? 0) + 1);
      return inner.getRows(name);
    },
    getRowsOrEmpty(name) {
      readCounts.set(name, (readCounts.get(name) ?? 0) + 1);
      return inner.getRowsOrEmpty(name);
    },
    appendRows: (name, rows) => inner.appendRows(name, rows),
    updateRows: (name, predicate, updater) =>
      inner.updateRows(name, predicate, updater),
    upsertRows: (name, keyFields, entries, options) =>
      inner.upsertRows(name, keyFields, entries, options),
    deleteRows: (name, predicate) => inner.deleteRows(name, predicate),
  };

  return {
    store,
    getLockCalls: () => lockCalls,
    resetReads: () => readCounts.clear(),
    readsOf: (name: SheetName) => readCounts.get(name) ?? 0,
  };
}

function setupSchool() {
  const tracked = createTrackedStore();
  const clock = createTestClock('2026-12-13T10:00:00.000Z');
  const backend = createBackend(
    tracked.store,
    createNodeCryptoProvider(),
    clock,
    {
      cache: createInMemoryCacheStore(clock),
      secrets: createInMemorySecretStore(),
    },
  );

  backend.setupWorkbook({
    initialAdminUsername: 'admin',
    initialAdminPassword: 'AdminPassword1!',
    initialAdminFullName: 'ฝ่ายวิชาการ',
  });
  const adminLogin = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  });

  backend.createTeacher({
    token: adminLogin.token,
    username: 'teacher1',
    fullName: 'ครูสมศรี ใจดี',
    initialPassword: 'Teacher123!',
  });
  const teacherLogin = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  });

  const term = backend.createTerm({
    token: adminLogin.token,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });

  backend.upsertStudent({
    token: adminLogin.token,
    termId: term.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  backend.upsertStudent({
    token: adminLogin.token,
    termId: term.id,
    studentCode: '69002',
    fullName: 'เด็กหญิงมานี ขยัน',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 4,
    status: 'active',
  });
  backend.upsertStudent({
    token: adminLogin.token,
    termId: term.id,
    studentCode: '69003',
    fullName: 'เด็กชายปิติ ย้ายออก',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'withdrawn',
  });

  // Activate student 69001 with custom password
  const initLogin = backend.studentLogin({
    studentCode: '69001',
    password: '69001',
  });
  const activeStudent = backend.studentChangePassword({
    token: initLogin.token,
    newPassword: 'MySecret99',
  });

  return {
    tracked,
    clock,
    backend,
    adminToken: adminLogin.token,
    adminId: adminLogin.account.id,
    teacherToken: teacherLogin.token,
    teacherId: teacherLogin.account.id,
    term,
    activeStudentToken: activeStudent.token,
  };
}

describe('Teacher & Admin Student Password Reset backend contract', () => {
  it('lists active Student Accounts with default/custom password status lock-free without scanning TeachingAssignments or Scores', () => {
    const { tracked, backend, adminToken, teacherToken, activeStudentToken, term } =
      setupSchool();

    // Student and invalid tokens rejected
    for (const badToken of [activeStudentToken, 'bad-token']) {
      const res = handleAction(backend, {
        action: 'listStudentAccounts',
        payload: { token: badToken },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('UNAUTHORIZED');
      }
    }

    // Teacher can list all active students across all rooms without locks or score reads
    const locksBefore = tracked.getLockCalls();
    tracked.resetReads();
    const list = backend.listStudentAccounts(teacherToken);

    expect(tracked.getLockCalls()).toBe(locksBefore);
    expect(tracked.readsOf('TeachingAssignments')).toBe(0);
    expect(tracked.readsOf('Scores')).toBe(0);

    expect(list.termId).toBe(term.id);
    expect(list.termDisplayLabel).toBe('1/2569');
    expect(list.items.map((item) => [item.studentCode, item.passwordStatus])).toEqual([
      ['69001', 'custom'],
      ['69002', 'default'],
    ]);

    // Admin sees identical lightweight list
    expect(backend.listStudentAccounts(adminToken).items).toHaveLength(2);
  });

  it('allows cross-room Teacher and Admin to reset passwords, immediately invalidating tokens, clearing 15-min lockout, forcing change on next login, and auditing RESET_STUDENT_PASSWORD', () => {
    const {
      tracked,
      backend,
      adminToken,
      adminId,
      teacherToken,
      teacherId,
      activeStudentToken,
    } = setupSchool();

    // Trigger 15-minute failed-login lockout for 69001
    for (let i = 0; i < 4; i += 1) {
      expect(() =>
        backend.studentLogin({ studentCode: '69001', password: 'wrong' }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: 'wrong' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    // Student token cannot reset passwords
    const studentResetAttempt = handleAction(backend, {
      action: 'resetStudentPassword',
      payload: { token: activeStudentToken, studentCode: '69001' },
    });
    expect(studentResetAttempt.ok).toBe(false);
    if (!studentResetAttempt.ok) {
      expect(studentResetAttempt.error.code).toBe('UNAUTHORIZED');
    }

    // Cross-room Teacher resets 69001
    backend.resetStudentPassword({
      token: teacherToken,
      studentCode: '69001',
    });

    // Prior active token is immediately invalidated for both session & score view
    expect(() => backend.studentGetSession(activeStudentToken)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
    expect(() =>
      backend.studentGetScoreView({ token: activeStudentToken }),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    // Password status immediately flips back to 'default'
    const afterResetList = backend.listStudentAccounts(teacherToken);
    expect(
      afterResetList.items.find((i) => i.studentCode === '69001')
        ?.passwordStatus,
    ).toBe('default');

    // Old custom password no longer works
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: 'MySecret99' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    // Lockout was cleared: student can log in immediately with student_code into must_change_password
    const reLogin = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    expect(reLogin.student.scope).toBe('must_change_password');

    // Student sets a new password, then Admin resets 69001 as well
    const reActivated = backend.studentChangePassword({
      token: reLogin.token,
      newPassword: 'NewPersonal88',
    });
    expect(backend.studentGetSession(reActivated.token).studentCode).toBe('69001');

    backend.resetStudentPassword({
      token: adminToken,
      studentCode: '69001',
    });
    expect(() => backend.studentGetSession(reActivated.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    // Withdrawn or unknown student rejected with NOT_FOUND
    expect(() =>
      backend.resetStudentPassword({
        token: adminToken,
        studentCode: '69003',
      }),
    ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));

    // Verify RESET_STUDENT_PASSWORD Audit Logs for both Teacher and Admin actors
    const resetLogs = tracked.store
      .getRows('AuditLogs')
      .filter((r) => r.action_type === 'RESET_STUDENT_PASSWORD');
    expect(resetLogs).toHaveLength(2);
    expect(resetLogs[0]).toMatchObject({
      actor_user_id: teacherId,
      action_type: 'RESET_STUDENT_PASSWORD',
      target_entity_id: '69001',
    });
    expect(JSON.parse(resetLogs[0]!.summary_json ?? '{}')).toMatchObject({
      studentCode: '69001',
      studentName: 'เด็กชายกิตติ ใจดี',
    });
    expect(resetLogs[1]).toMatchObject({
      actor_user_id: adminId,
      action_type: 'RESET_STUDENT_PASSWORD',
      target_entity_id: '69001',
    });
  });
});
