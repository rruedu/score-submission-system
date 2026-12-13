import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { handleAction } from '../src/router.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

describe('Room-wide Student Score Report API (ADR-0004)', () => {
  it('allows any authenticated Teacher and Admin to fetch read-only room scores across all Teaching Assignments while hiding Hidden periods and withdrawn students', () => {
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
      username: 'teacherA',
      fullName: 'ครูสมศรี คณิตศาสตร์',
      initialPassword: 'Password1!',
    });
    backend.createTeacher({
      token: adminToken,
      username: 'teacherB',
      fullName: 'ครูสมชาย ภาษาไทย',
      initialPassword: 'Password1!',
    });
    backend.createTeacher({
      token: adminToken,
      username: 'advisorC',
      fullName: 'ครูที่ปรึกษา ไม่ได้สอนห้องนี้',
      initialPassword: 'Password1!',
    });

    const term = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });

    const s2 = backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 2,
      status: 'active',
    });
    const s1 = backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69003',
      fullName: 'เด็กชายย้ายออก',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 3,
      status: 'withdrawn',
    });

    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term.id,
      periodKey: 'midterm',
      status: 'locked',
    });

    const tokenA = backend.login({ username: 'teacherA', password: 'Password1!' }).token;
    const tokenB = backend.login({ username: 'teacherB', password: 'Password1!' }).token;
    const tokenC = backend.login({ username: 'advisorC', password: 'Password1!' }).token;

    // Create out of subject-code order to verify sorting
    const thai = backend.createTeachingAssignment({
      token: tokenB,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ท21101',
      subjectName: 'ภาษาไทย 1',
      maxScores: { pre_midterm: 30, midterm: 20, post_midterm: 20, final: 30 },
    });
    const math = backend.createTeachingAssignment({
      token: tokenA,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });

    // Teacher A saves 0 for s1 and 20 for s2, and submits pre_midterm
    backend.saveScoreBatch({
      token: tokenA,
      assignmentId: math.id,
      updates: [
        { studentId: s1.id, periodKey: 'pre_midterm', value: 0 },
        { studentId: s2.id, periodKey: 'pre_midterm', value: 20 },
      ],
    });
    backend.submitGradingPeriod({
      token: tokenA,
      assignmentId: math.id,
      periodKey: 'pre_midterm',
    });

    // Teacher B saves draft score for s1 only (leaves s2 blank and does NOT submit)
    backend.saveScoreBatch({
      token: tokenB,
      assignmentId: thai.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 27.5 }],
    });

    // Unauthenticated call fails
    expect(() =>
      backend.getRoomScoreReport({
        token: 'bad-token',
        termId: term.id,
        gradeLevel: 'ม.1',
        room: '1',
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    // Teacher C (teaches NO subjects in ม.1/1) can still read the room report via router
    const routed = handleAction(backend, {
      action: 'getRoomScoreReport',
      payload: {
        token: tokenC,
        termId: term.id,
        gradeLevel: 'ม.1',
        room: '1',
      },
    });
    expect(routed.ok).toBe(true);
    if (!routed.ok) {
      return;
    }
    const report = routed.data as ReturnType<typeof backend.getRoomScoreReport>;

    expect(report.visiblePeriodKeys).toEqual(['pre_midterm', 'midterm']);
    expect(report.students.map((s) => s.studentCode)).toEqual(['69001', '69002']);
    expect(report.assignments.map((a) => a.subjectCode)).toEqual([
      'ค21101',
      'ท21101',
    ]);

    const mathReport = report.assignments[0]!;
    expect(mathReport.teacherName).toBe('ครูสมศรี คณิตศาสตร์');
    expect(mathReport.submissionStatuses.pre_midterm).toBe('submitted');
    expect(mathReport.scoresByStudentId[s1.id]).toEqual({
      pre_midterm: 0,
      midterm: null,
    });
    expect('post_midterm' in (mathReport.scoresByStudentId[s1.id] ?? {})).toBe(
      false,
    );

    const thaiReport = report.assignments[1]!;
    expect(thaiReport.submissionStatuses.pre_midterm).toBe('draft');
    expect(thaiReport.scoresByStudentId[s1.id]?.pre_midterm).toBe(27.5);
    expect(thaiReport.scoresByStudentId[s2.id]?.pre_midterm).toBeNull();

    // Admin can also call getRoomScoreReport and gets the same non-hidden visiblePeriodKeys
    const adminReport = backend.getRoomScoreReport({
      token: adminToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(adminReport.visiblePeriodKeys).toEqual(['pre_midterm', 'midterm']);
    expect(adminReport.assignments).toHaveLength(2);
  });
});
