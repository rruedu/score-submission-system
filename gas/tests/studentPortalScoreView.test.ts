import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
} from '../src/ports.js';
import { handleAction } from '../src/router.js';
import {
  createInMemorySheetStore,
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
    ensureSheet: (name, headers) => inner.ensureSheet(name, headers),
    listSheets: () => inner.listSheets(),
    getRows: (name) => inner.getRows(name),
    getRowsOrEmpty: (name) => inner.getRowsOrEmpty(name),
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
  };
}

function setupMultiTermSchool() {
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
  const adminToken = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  }).token;

  backend.createTeacher({
    token: adminToken,
    username: 'teacher1',
    fullName: 'ครูสมศรี ใจดี',
    initialPassword: 'Teacher123!',
  });
  const teacherToken = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;

  // Past Academic Term: 1/2568 (student in ม.1/1, seat 5)
  const term1 = backend.createTerm({
    token: adminToken,
    academicYear: '2568',
    termNumber: '1',
    displayLabel: '1/2568',
    activate: true,
  });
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
    status: 'open',
  });
  const studentTerm1 = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 5,
    status: 'active',
  });
  const pastMath = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term1.id,
    gradeLevel: 'ม.1',
    room: '1',
    subjectCode: 'ค21101',
    subjectName: 'คณิตศาสตร์ 1',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: pastMath.id,
    updates: [
      { studentId: studentTerm1.id, periodKey: 'pre_midterm', value: 21 },
      { studentId: studentTerm1.id, periodKey: 'midterm', value: 16 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: pastMath.id,
    periodKey: 'pre_midterm',
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: pastMath.id,
    periodKey: 'midterm',
  });
  // Release pre_midterm and midterm on past term 1/2568
  backend.setGradingPeriodRelease({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    released: true,
  });
  backend.setGradingPeriodRelease({
    token: adminToken,
    termId: term1.id,
    periodKey: 'midterm',
    released: true,
  });

  // Unrelated past term where 69001 was NOT enrolled
  const otherTerm = backend.createTerm({
    token: adminToken,
    academicYear: '2567',
    termNumber: '2',
    displayLabel: '2/2567',
    activate: false,
  });

  // Current Active Academic Term: 1/2569 (student promoted to ม.2/3, seat 2)
  const term2 = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term2.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });
  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term2.id,
    periodKey: 'midterm',
    status: 'open',
  });
  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term2.id,
    periodKey: 'post_midterm',
    status: 'open',
  });
  // Existing classmate in ม.2/3 so English midterm can be submitted before 69001 joins
  const classmateTerm2 = backend.upsertStudent({
    token: adminToken,
    termId: term2.id,
    studentCode: '69005',
    fullName: 'เด็กหญิงสมใจ เพื่อนร่วมห้อง',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 1,
    status: 'active',
  });

  // Teaching Assignment 3: English — midterm submitted before 69001 transferred in (leaving 69001 blank/null on midterm),
  // pre_midterm submitted later with 0 for 69001 (below half!)
  const eng = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'อ22101',
    subjectName: 'ภาษาอังกฤษ 3',
    maxScores: { pre_midterm: 20, midterm: 20, post_midterm: 30, final: 30 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: eng.id,
    updates: [
      { studentId: classmateTerm2.id, periodKey: 'midterm', value: 18 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: eng.id,
    periodKey: 'midterm',
  });

  const studentTerm2 = backend.upsertStudent({
    token: adminToken,
    termId: term2.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ ใจดี',
    gradeLevel: 'ม.2',
    room: '3',
    seatNumber: 2,
    status: 'active',
  });

  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: eng.id,
    updates: [
      { studentId: classmateTerm2.id, periodKey: 'pre_midterm', value: 16 },
      { studentId: studentTerm2.id, periodKey: 'pre_midterm', value: 0 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: eng.id,
    periodKey: 'pre_midterm',
  });

  // Teaching Assignment 1: Thai — pre_midterm submitted (12.5/25 = exact half, NOT below half),
  // midterm submitted (9.5/20 = below half), post_midterm submitted (24/25 — UNRELEASED!)
  const thai = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ท22101',
    subjectName: 'ภาษาไทย 3',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: thai.id,
    updates: [
      { studentId: classmateTerm2.id, periodKey: 'pre_midterm', value: 20 },
      { studentId: classmateTerm2.id, periodKey: 'midterm', value: 15 },
      { studentId: classmateTerm2.id, periodKey: 'post_midterm', value: 20 },
      { studentId: studentTerm2.id, periodKey: 'pre_midterm', value: 12.5 },
      { studentId: studentTerm2.id, periodKey: 'midterm', value: 9.5 },
      { studentId: studentTerm2.id, periodKey: 'post_midterm', value: 24 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: thai.id,
    periodKey: 'pre_midterm',
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: thai.id,
    periodKey: 'midterm',
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: thai.id,
    periodKey: 'post_midterm',
  });

  // Teaching Assignment 2: Science — pre_midterm DRAFT (19/25 must NOT leak!), midterm NOT_STARTED
  const sci = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ว22101',
    subjectName: 'วิทยาศาสตร์ 3',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: sci.id,
    updates: [
      { studentId: studentTerm2.id, periodKey: 'pre_midterm', value: 19 },
    ],
  });

  // Teaching Assignment 4: Activity — pre_midterm maxScore === 0 with value 0 (must NOT flag below half!)
  const activity = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term2.id,
    gradeLevel: 'ม.2',
    room: '3',
    subjectCode: 'ก22901',
    subjectName: 'กิจกรรมแนะแนว',
    maxScores: { pre_midterm: 0, midterm: 0, post_midterm: 50, final: 50 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: activity.id,
    updates: [
      { studentId: classmateTerm2.id, periodKey: 'pre_midterm', value: 0 },
      { studentId: studentTerm2.id, periodKey: 'pre_midterm', value: 0 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: activity.id,
    periodKey: 'pre_midterm',
  });

  // Activate student 69001 account
  const mustChangeLogin = backend.studentLogin({
    studentCode: '69001',
    password: '69001',
  });
  const activeLogin = backend.studentChangePassword({
    token: mustChangeLogin.token,
    newPassword: 'StudentSecret1',
  });

  return {
    tracked,
    backend,
    adminToken,
    teacherToken,
    term1,
    term2,
    otherTerm,
    mustChangeToken: mustChangeLogin.token,
    activeStudentToken: activeLogin.token,
  };
}

describe('Student Portal studentGetScoreView backend contract', () => {
  it('enforces active Student token scope, rejects Teacher/Admin/must_change_password tokens, and runs lock-free', () => {
    const {
      tracked,
      backend,
      adminToken,
      teacherToken,
      activeStudentToken,
    } = setupMultiTermSchool();

    // Create a second student still in must_change_password state
    const term2 = backend.listTerms(adminToken).find((t) => t.isActive)!;
    backend.upsertStudent({
      token: adminToken,
      termId: term2.id,
      studentCode: '69099',
      fullName: 'นักเรียน ใหม่',
      gradeLevel: 'ม.2',
      room: '3',
      seatNumber: 9,
      status: 'active',
    });
    const mustChangeRes = backend.studentLogin({
      studentCode: '69099',
      password: '69099',
    });

    // must_change_password token -> FORBIDDEN
    const mustChangeAttempt = handleAction(backend, {
      action: 'studentGetScoreView',
      payload: { token: mustChangeRes.token },
    });
    expect(mustChangeAttempt.ok).toBe(false);
    if (!mustChangeAttempt.ok) {
      expect(mustChangeAttempt.error.code).toBe('FORBIDDEN');
    }

    // Teacher and Admin tokens -> UNAUTHORIZED
    for (const nonStudentToken of [adminToken, teacherToken, 'bad-token']) {
      const res = handleAction(backend, {
        action: 'studentGetScoreView',
        payload: { token: nonStudentToken },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('UNAUTHORIZED');
      }
    }

    // Active Student token succeeds with zero LockService calls and zero sheet writes
    const locksBefore = tracked.getLockCalls();
    const writesBefore = tracked.getWriteCalls();
    const emptyReleaseView = backend.studentGetScoreView({
      token: activeStudentToken,
    });
    expect(tracked.getLockCalls()).toBe(locksBefore);
    expect(tracked.getWriteCalls()).toBe(writesBefore);

    // No periods released yet on 1/2569 -> empty releasedPeriodKeys and assignments
    expect(emptyReleaseView.selectedTerm.displayLabel).toBe('1/2569');
    expect(emptyReleaseView.releasedPeriodKeys).toEqual([]);
    expect(emptyReleaseView.assignments).toEqual([]);
    expect(emptyReleaseView.availableTerms.map((t) => t.displayLabel)).toEqual([
      '1/2569',
      '1/2568',
    ]);
  });

  it('omits unreleased periods, masks unsubmitted draft scores, distinguishes 0 vs blank, flags strictly below-half, and supports multi-term switching', () => {
    const {
      backend,
      adminToken,
      term1,
      term2,
      otherTerm,
      activeStudentToken,
    } = setupMultiTermSchool();

    // Release ONLY pre_midterm and midterm for 1/2569 (leave post_midterm unreleased even though submitted!)
    backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term2.id,
      periodKey: 'pre_midterm',
      released: true,
    });
    backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term2.id,
      periodKey: 'midterm',
      released: true,
    });

    const view = backend.studentGetScoreView({ token: activeStudentToken });

    expect(view.student).toEqual({
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.2',
      room: '3',
      seatNumber: 2,
    });
    expect(view.releasedPeriodKeys).toEqual(['pre_midterm', 'midterm']);
    expect(view.assignments).toHaveLength(4);

    // 1. Thai: exact half (12.5/25) -> isBelowHalf: false; 9.5/20 -> isBelowHalf: true; post_midterm omitted!
    const thai = view.assignments.find((s) => s.subjectCode === 'ท22101')!;
    expect(Object.keys(thai.periods)).toEqual(['pre_midterm', 'midterm']);
    expect('post_midterm' in thai.periods).toBe(false);
    expect(thai.teacherName).toBe('ครูสมศรี ใจดี');
    expect(thai.periods.pre_midterm).toEqual({
      status: 'submitted',
      value: 12.5,
      maxScore: 25,
      isBelowHalf: false,
    });
    expect(thai.periods.midterm).toEqual({
      status: 'submitted',
      value: 9.5,
      maxScore: 20,
      isBelowHalf: true,
    });
    expect(thai.releasedEarnedTotal).toBe(22);
    expect(thai.releasedMaxTotal).toBe(45);
    expect(thai.hasBelowHalf).toBe(true);

    // 2. Science: draft (19) and not_started -> pending, draft number 19 never present in payload!
    const sci = view.assignments.find((s) => s.subjectCode === 'ว22101')!;
    expect(sci.periods.pre_midterm).toEqual({ status: 'pending', maxScore: 25 });
    expect(sci.periods.midterm).toEqual({ status: 'pending', maxScore: 20 });
    expect(JSON.stringify(sci.periods)).not.toContain('19');
    expect(sci.releasedEarnedTotal).toBeNull();
    expect(sci.releasedMaxTotal).toBe(45);
    expect(sci.hasBelowHalf).toBe(false);

    // 3. English: 0/20 is submitted & below half; blank is submitted value=null & NOT below half
    const eng = view.assignments.find((s) => s.subjectCode === 'อ22101')!;
    expect(eng.periods.pre_midterm).toEqual({
      status: 'submitted',
      value: 0,
      maxScore: 20,
      isBelowHalf: true,
    });
    expect(eng.periods.midterm).toEqual({
      status: 'submitted',
      value: null,
      maxScore: 20,
      isBelowHalf: false,
    });
    expect(eng.releasedEarnedTotal).toBe(0);
    expect(eng.releasedMaxTotal).toBe(40);
    expect(eng.hasBelowHalf).toBe(true);

    // 4. Activity: maxScore === 0 with value 0 is NOT flagged below half
    const act = view.assignments.find((s) => s.subjectCode === 'ก22901')!;
    expect(act.periods.pre_midterm).toEqual({
      status: 'submitted',
      value: 0,
      maxScore: 0,
      isBelowHalf: false,
    });
    expect(act.hasBelowHalf).toBe(false);

    // Switch to past Academic Term 1/2568 -> reflects ม.1/1 seat 5 and past scores
    const pastView = backend.studentGetScoreView({
      token: activeStudentToken,
      termId: term1.id,
    });
    expect(pastView.selectedTerm.displayLabel).toBe('1/2568');
    expect(pastView.selectedTerm.isActive).toBe(false);
    expect(pastView.student).toEqual({
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ใจดี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 5,
    });
    expect(pastView.releasedPeriodKeys).toEqual(['pre_midterm', 'midterm']);
    expect(pastView.assignments).toHaveLength(1);
    expect(pastView.assignments[0]).toMatchObject({
      subjectCode: 'ค21101',
      releasedEarnedTotal: 37,
      releasedMaxTotal: 45,
      hasBelowHalf: false,
    });

    // Requesting a term where the student was never enrolled -> NOT_FOUND
    expect(() =>
      backend.studentGetScoreView({
        token: activeStudentToken,
        termId: otherTerm.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});
