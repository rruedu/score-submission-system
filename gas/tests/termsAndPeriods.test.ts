import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { hashPassword } from '../src/context.js';
import {
  createInMemorySheetStore,
  SHEET_HEADERS,
  type SheetName,
} from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupAdminAndTeacher() {
  const store = createInMemorySheetStore();
  const backend = createBackend(
    store,
    createNodeCryptoProvider(),
    createTestClock(),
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
  return { store, backend, adminToken, teacherToken };
}

describe('Academic Terms and Global Grading Period Controls', () => {
  it('initializes all four Grading Periods as hidden, enforces a single active term, and strips hidden periods for Teachers', () => {
    const { store, backend, adminToken, teacherToken } = setupAdminAndTeacher();

    const term1 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    expect(term1.isActive).toBe(true);
    expect(term1.periodControls.map((p) => [p.periodKey, p.status])).toEqual([
      ['pre_midterm', 'hidden'],
      ['midterm', 'hidden'],
      ['post_midterm', 'hidden'],
      ['final', 'hidden'],
    ]);

    expect(backend.listTerms(teacherToken)[0]?.periodControls).toEqual([]);

    const updated = backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    expect(
      updated.periodControls.find((p) => p.periodKey === 'pre_midterm')?.status,
    ).toBe('open');

    const teacherTerm1 = backend.listTerms(teacherToken)[0];
    expect(teacherTerm1?.periodControls.map((p) => [p.periodKey, p.status])).toEqual([
      ['pre_midterm', 'open'],
    ]);

    const term2 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    expect(term2.isActive).toBe(true);

    const adminTerms = backend.listTerms(adminToken);
    expect(adminTerms.filter((t) => t.isActive)).toHaveLength(1);
    expect(adminTerms.find((t) => t.id === term1.id)?.isActive).toBe(false);

    const teacherPastTerm1 = backend
      .listTerms(teacherToken)
      .find((t) => t.id === term1.id);
    expect(
      teacherPastTerm1?.periodControls.map((p) => [p.periodKey, p.status]),
    ).toEqual([['pre_midterm', 'locked']]);

    expect(() =>
      backend.setGradingPeriodStatus({
        token: teacherToken,
        termId: term2.id,
        periodKey: 'pre_midterm',
        status: 'open',
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'SET_PERIOD_STATUS'),
    ).toBe(true);
  });

  it('controls Score Release independently from Teacher status across active and past terms, enforces Admin role, and records SET_SCORE_RELEASE Audit Logs', () => {
    const { store, backend, adminToken, teacherToken } = setupAdminAndTeacher();

    const term1 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    // Newly created terms default studentReleased to false on all 4 periods
    expect(
      term1.periodControls.map((p) => [p.periodKey, p.status, p.studentReleased]),
    ).toEqual([
      ['pre_midterm', 'hidden', false],
      ['midterm', 'hidden', false],
      ['post_midterm', 'hidden', false],
      ['final', 'hidden', false],
    ]);

    // Open pre_midterm and lock midterm for teachers
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'midterm',
      status: 'locked',
    });

    // Create an assignment and override-unlock midterm to verify release does not clear overrides
    backend.upsertStudent({
      token: adminToken,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    const assignment = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    backend.setPeriodOverrideUnlock({
      token: adminToken,
      assignmentId: assignment.id,
      periodKey: 'midterm',
      unlocked: true,
    });

    // Toggle Score Release ON for midterm (locked) and post_midterm (hidden)
    const releasedMidterm = backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term1.id,
      periodKey: 'midterm',
      released: true,
    });
    expect(
      releasedMidterm.periodControls.find((p) => p.periodKey === 'midterm'),
    ).toMatchObject({
      periodKey: 'midterm',
      status: 'locked',
      studentReleased: true,
    });
    expect(
      releasedMidterm.periodControls.find((p) => p.periodKey === 'pre_midterm'),
    ).toMatchObject({
      periodKey: 'pre_midterm',
      status: 'open',
      studentReleased: false,
    });

    // Override unlock on midterm remains untouched by release toggle
    const assignmentAfterRelease = backend
      .listTeachingAssignments(teacherToken, term1.id)
      .find((a) => a.id === assignment.id);
    expect(assignmentAfterRelease?.overrideUnlocks.midterm).toBe(true);

    // Changing Teacher status does NOT wipe out studentReleased
    const reopenedMidterm = backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'midterm',
      status: 'open',
    });
    expect(
      reopenedMidterm.periodControls.find((p) => p.periodKey === 'midterm'),
    ).toMatchObject({
      periodKey: 'midterm',
      status: 'open',
      studentReleased: true,
    });

    // Activate a newer term so term1 becomes an inactive (past) Academic Term
    backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });

    // Admin can still toggle Score Release OFF on a past Academic Term without changing status
    const unreleasedPast = backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term1.id,
      periodKey: 'midterm',
      released: false,
    });
    expect(unreleasedPast.isActive).toBe(false);
    expect(
      unreleasedPast.periodControls.find((p) => p.periodKey === 'midterm'),
    ).toMatchObject({
      periodKey: 'midterm',
      status: 'open',
      studentReleased: false,
    });

    // Role enforcement: Teacher -> FORBIDDEN, unauthenticated / unknown token -> UNAUTHORIZED
    expect(() =>
      backend.setGradingPeriodRelease({
        token: teacherToken,
        termId: term1.id,
        periodKey: 'pre_midterm',
        released: true,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    expect(() =>
      backend.setGradingPeriodRelease({
        token: '',
        termId: term1.id,
        periodKey: 'pre_midterm',
        released: true,
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    expect(() =>
      backend.setGradingPeriodRelease({
        token: 'student-or-invalid-token',
        termId: term1.id,
        periodKey: 'pre_midterm',
        released: true,
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    // Audit Logs contain both SET_SCORE_RELEASE transitions with Admin actor, term, period, and new state
    const adminUser = store.getRows('Users').find((u) => u.role === 'admin');
    const releaseLogs = store
      .getRows('AuditLogs')
      .filter((r) => r.action_type === 'SET_SCORE_RELEASE');
    expect(releaseLogs).toHaveLength(2);
    expect(releaseLogs[0]).toMatchObject({
      actor_user_id: adminUser?.user_id,
      action_type: 'SET_SCORE_RELEASE',
      target_entity_id: term1.id,
    });
    expect(JSON.parse(releaseLogs[0]!.summary_json ?? '{}')).toEqual({
      displayLabel: '1/2569',
      periodKey: 'midterm',
      released: true,
    });
    expect(JSON.parse(releaseLogs[1]!.summary_json ?? '{}')).toEqual({
      displayLabel: '1/2569',
      periodKey: 'midterm',
      released: false,
    });
  });

  it('defaults legacy PeriodControls rows lacking student_released to false and upgrades cleanly on toggle', () => {
    const store = createInMemorySheetStore();
    const crypto = createNodeCryptoProvider();
    const clock = createTestClock();
    // Simulate a pre-upgrade workbook without re-running setupWorkbook:
    // PeriodControls only has the legacy 4 columns (no student_released).
    for (const sheetName of Object.keys(SHEET_HEADERS) as SheetName[]) {
      const headers =
        sheetName === 'PeriodControls'
          ? ['term_id', 'period_key', 'status', 'updated_at']
          : SHEET_HEADERS[sheetName];
      store.ensureSheet(sheetName, headers);
    }
    const salt = crypto.randomHex(16);
    store.appendRows('Users', [
      {
        user_id: 'u-admin',
        username: 'admin',
        salt,
        password_hash: hashPassword(crypto, salt, 'AdminPassword1!'),
        full_name: 'ฝ่ายวิชาการ',
        role: 'admin',
        status: 'active',
        created_at: '2025-11-01T00:00:00.000Z',
        updated_at: '2025-11-01T00:00:00.000Z',
      },
    ]);

    const backend = createBackend(store, crypto, clock);
    const adminToken = backend.login({
      username: 'admin',
      password: 'AdminPassword1!',
    }).token;

    // Seed a legacy term + legacy 4-column PeriodControls rows directly
    store.appendRows('Terms', [
      {
        term_id: 'legacy-term-1',
        academic_year: '2568',
        term_number: '2',
        display_label: '2/2568',
        is_active: 'true',
        created_at: '2025-11-01T00:00:00.000Z',
      },
    ]);
    store.appendRows('PeriodControls', [
      {
        term_id: 'legacy-term-1',
        period_key: 'pre_midterm',
        status: 'locked',
        updated_at: '2025-12-01T00:00:00.000Z',
      },
    ]);

    const listedBefore = backend.listTerms(adminToken);
    expect(listedBefore).toHaveLength(1);
    expect(
      listedBefore[0]?.periodControls.map((p) => [
        p.periodKey,
        p.status,
        p.studentReleased,
      ]),
    ).toEqual([
      ['pre_midterm', 'locked', false],
      ['midterm', 'hidden', false],
      ['post_midterm', 'hidden', false],
      ['final', 'hidden', false],
    ]);

    // Toggle Score Release ON for the legacy row -> preserves 'locked' status and persists true
    const afterRelease = backend.setGradingPeriodRelease({
      token: adminToken,
      termId: 'legacy-term-1',
      periodKey: 'pre_midterm',
      released: true,
    });
    expect(
      afterRelease.periodControls.find((p) => p.periodKey === 'pre_midterm'),
    ).toMatchObject({
      periodKey: 'pre_midterm',
      status: 'locked',
      studentReleased: true,
    });

    // Reload via listTerms confirms persistence
    const listedAfter = backend.listTerms(adminToken);
    expect(
      listedAfter[0]?.periodControls.find((p) => p.periodKey === 'pre_midterm'),
    ).toMatchObject({
      status: 'locked',
      studentReleased: true,
    });
  });
});
