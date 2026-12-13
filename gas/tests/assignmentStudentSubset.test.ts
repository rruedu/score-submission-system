import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
} from '../src/ports.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupSchool() {
  const store = createInMemorySheetStore();
  const clock = createTestClock('2026-12-13T10:00:00.000Z');
  const backend = createBackend(store, createNodeCryptoProvider(), clock, {
    cache: createInMemoryCacheStore(clock),
    secrets: createInMemorySecretStore(),
  });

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
  backend.createTeacher({
    token: adminToken,
    username: 'teacher2',
    fullName: 'ครูสมชาย',
    initialPassword: 'Teacher123!',
  });
  const teacherToken = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;
  const otherTeacherToken = backend.login({
    username: 'teacher2',
    password: 'Teacher123!',
  }).token;

  const term = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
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
    status: 'open',
  });
  backend.setGradingPeriodRelease({
    token: adminToken,
    termId: term.id,
    periodKey: 'pre_midterm',
    released: true,
  });

  const s1 = backend.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69001',
    fullName: 'นักเรียน หนึ่ง',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  const s2 = backend.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69002',
    fullName: 'นักเรียน สอง',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'active',
  });
  const s3 = backend.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69003',
    fullName: 'นักเรียน สาม',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 3,
    status: 'active',
  });
  const room2Student = backend.upsertStudent({
    token: adminToken,
    termId: term.id,
    studentCode: '69099',
    fullName: 'นักเรียน ห้องสอง',
    gradeLevel: 'ม.1',
    room: '2',
    seatNumber: 1,
    status: 'active',
  });

  const activateStudent = (code: string, pwd: string) => {
    const init = backend.studentLogin({ studentCode: code, password: code });
    return backend.studentChangePassword({ token: init.token, newPassword: pwd });
  };
  const student1Token = activateStudent('69001', 'Pass69001').token;
  const student2Token = activateStudent('69002', 'Pass69002').token;

  return {
    backend,
    adminToken,
    teacherToken,
    otherTeacherToken,
    term,
    s1,
    s2,
    s3,
    room2Student,
    student1Token,
    student2Token,
  };
}

describe('Optional per-assignment Student subset (ADR-0009)', () => {
  it('filters detail, score entry, submission completeness, dashboard, reports, export, and Student Portal to enrolled students only', () => {
    const {
      backend,
      adminToken,
      teacherToken,
      term,
      s1,
      s2,
      s3,
      room2Student,
      student1Token,
      student2Token,
    } = setupSchool();

    // Teacher can list active students in ม.1/1 before creating an elective assignment
    const roomStudents = backend.listRoomStudents({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(roomStudents.map((s) => s.studentCode)).toEqual([
      '69001',
      '69002',
      '69003',
    ]);

    // Reject empty subset, cross-room student, or multi-room with subset
    expect(() =>
      backend.createTeachingAssignment({
        token: teacherToken,
        termId: term.id,
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: 'ว21201',
        subjectName: 'วิทย์เพิ่มเติม',
        maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
        enrolledStudentIds: [],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.createTeachingAssignment({
        token: teacherToken,
        termId: term.id,
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: 'ว21201',
        subjectName: 'วิทย์เพิ่มเติม',
        maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
        enrolledStudentIds: [s1.id, room2Student.id],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.createTeachingAssignments({
        token: teacherToken,
        termId: term.id,
        rooms: [
          { gradeLevel: 'ม.1', room: '1' },
          { gradeLevel: 'ม.1', room: '2' },
        ],
        subjectCode: 'ว21201',
        subjectName: 'วิทย์เพิ่มเติม',
        maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
        enrolledStudentIds: [s1.id],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Create 1-room elective assignment enrolling ONLY s1 (1 of 3 students)
    const elective = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21201',
      subjectName: 'วิทย์เพิ่มเติม',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      enrolledStudentIds: [s1.id],
    });
    expect(elective.studentScope).toBe('selected_students');
    expect(elective.enrolledStudentIds).toEqual([s1.id]);
    expect(elective.activeStudentCount).toBe(1);
    expect(elective.roomActiveStudentCount).toBe(3);

    // Whole-room assignment for comparison
    const coreMath = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    expect(coreMath.studentScope).toBe('whole_room');
    expect(coreMath.activeStudentCount).toBe(3);

    // Mid-term transfer student s4 joins ม.1/1 -> auto-added to whole_room, NOT to selected_students!
    const s4 = backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69004',
      fullName: 'นักเรียน ย้ายเข้าใหม่',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 4,
      status: 'active',
    });
    const refreshedList = backend.listTeachingAssignments(teacherToken, term.id);
    const refreshedElective = refreshedList.find((a) => a.id === elective.id)!;
    const refreshedCore = refreshedList.find((a) => a.id === coreMath.id)!;
    expect(refreshedElective.activeStudentCount).toBe(1);
    expect(refreshedElective.roomActiveStudentCount).toBe(4);
    expect(refreshedCore.activeStudentCount).toBe(4);

    // Detail & saveScoreBatch only allow enrolled student s1 (rejects non-enrolled s2)
    const detail = backend.getTeachingAssignmentDetail(teacherToken, elective.id);
    expect(detail.students.map((s) => s.studentId)).toEqual([s1.id]);

    expect(() =>
      backend.saveScoreBatch({
        token: teacherToken,
        assignmentId: elective.id,
        updates: [{ studentId: s2.id, periodKey: 'pre_midterm', value: 18 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Entering score for s1 ONLY satisfies completeness -> can submit pre_midterm!
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: elective.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 23 }],
    });
    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: elective.id,
      periodKey: 'pre_midterm',
    });

    // Admin dashboard reports 1/1 completion (not 1/4)
    const dashboard = backend.getAdminDashboard(adminToken, term.id);
    const dashRow = dashboard.items.find((i) => i.assignment.id === elective.id)!;
    expect(dashRow.completionByPeriod.pre_midterm).toEqual({
      enteredCount: 1,
      totalActiveCount: 1,
    });

    // Consolidated export & RoomScoreReport only include s1 for elective
    const exported = backend.getConsolidatedExportData({
      token: adminToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    const expElective = exported.assignments.find(
      (a) => a.assignment.id === elective.id,
    )!;
    expect(expElective.students.map((s) => s.studentId)).toEqual([s1.id]);

    const roomReport = backend.getRoomScoreReport({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    const reportElective = roomReport.assignments.find(
      (a) => a.assignmentId === elective.id,
    )!;
    expect(reportElective.enrolledStudentIds).toEqual([s1.id]);
    expect(Object.keys(reportElective.scoresByStudentId)).toEqual([s1.id]);

    // Student Portal: s1 sees both ค21101 & ว21201, while non-enrolled s2 ONLY sees ค21101!
    const view1 = backend.studentGetScoreView({ token: student1Token });
    expect(view1.assignments.map((a) => a.subjectCode)).toEqual([
      'ค21101',
      'ว21201',
    ]);
    const view2 = backend.studentGetScoreView({ token: student2Token });
    expect(view2.assignments.map((a) => a.subjectCode)).toEqual(['ค21101']);
    expect(s3.id).toBeTruthy();
    expect(s4.id).toBeTruthy();
  });

  it('retains scores non-destructively when unchecking, blocks deletion on hidden scores, reverts open submitted periods when adding unscored students, and keeps locked periods intact', () => {
    const {
      backend,
      adminToken,
      teacherToken,
      otherTeacherToken,
      term,
      s1,
      s2,
      s3,
      student1Token,
      student2Token,
    } = setupSchool();

    const elective = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21202',
      subjectName: 'โครงงานวิทย์',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      enrolledStudentIds: [s1.id, s2.id],
    });

    // Enter scores for both s1 and s2 on pre_midterm & midterm and submit BOTH
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: elective.id,
      updates: [
        { studentId: s1.id, periodKey: 'pre_midterm', value: 22 },
        { studentId: s2.id, periodKey: 'pre_midterm', value: 19 },
        { studentId: s1.id, periodKey: 'midterm', value: 18 },
        { studentId: s2.id, periodKey: 'midterm', value: 16 },
      ],
    });
    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: elective.id,
      periodKey: 'pre_midterm',
    });
    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: elective.id,
      periodKey: 'midterm',
    });

    // Lock pre_midterm globally while leaving midterm open
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'locked',
    });

    // Non-owning teacher cannot edit enrolled students
    expect(() =>
      backend.updateTeachingAssignmentStudents({
        token: otherTeacherToken,
        assignmentId: elective.id,
        studentScope: 'selected_students',
        enrolledStudentIds: [s1.id],
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    // Warm Student Portal cache for s2 (currently sees ว21202)
    expect(
      backend
        .studentGetScoreView({ token: student2Token })
        .assignments.map((a) => a.subjectCode),
    ).toEqual(['ว21202']);

    // Teacher removes s2 and adds unscored s3:
    // - s2 is hidden immediately in Student Portal (cache invalidated via SheetStore adapter!)
    // - locked pre_midterm STAYS submitted
    // - open midterm REVERTS to draft because s3 has no midterm score yet!
    const updated = backend.updateTeachingAssignmentStudents({
      token: teacherToken,
      assignmentId: elective.id,
      studentScope: 'selected_students',
      enrolledStudentIds: [s1.id, s3.id],
    });
    expect(updated.submissionStatuses.pre_midterm).toBe('submitted');
    expect(updated.submissionStatuses.midterm).toBe('draft');
    expect(
      backend.studentGetScoreView({ token: student2Token }).assignments,
    ).toEqual([]);
    expect(
      backend
        .studentGetScoreView({ token: student1Token })
        .assignments.map((a) => a.subjectCode),
    ).toEqual(['ว21202']);

    // Roster still flags s2 with hasAnyScore: true (non-destructive retention!)
    const roster = backend.getTeachingAssignmentRoster(
      teacherToken,
      elective.id,
    );
    expect(
      roster.roomStudents.find((s) => s.studentId === s2.id)?.hasAnyScore,
    ).toBe(true);

    // Re-add s2 -> s2's original scores (22/19 and 18/16) are STILL intact!
    backend.updateTeachingAssignmentStudents({
      token: teacherToken,
      assignmentId: elective.id,
      studentScope: 'selected_students',
      enrolledStudentIds: [s1.id, s2.id],
    });
    const detailAfterReAdd = backend.getTeachingAssignmentDetail(
      teacherToken,
      elective.id,
    );
    expect(
      detailAfterReAdd.students.find((s) => s.studentId === s2.id)?.scores,
    ).toEqual({ pre_midterm: 19, midterm: 16 });

    // Audit log recorded UPDATE_ASSIGNMENT_STUDENTS
    const logs = backend.listAuditLogs({ token: adminToken, limit: 20 });
    expect(
      logs.some((log) => log.actionType === 'UPDATE_ASSIGNMENT_STUDENTS'),
    ).toBe(true);

    // Hidden-score delete guard (Q6-A): fresh assignment where s1 gets a score, then s1 is unchecked leaving only unscored s2 -> delete MUST STILL BE BLOCKED
    const guarded = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21203',
      subjectName: 'วิชาทดสอบลบ',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      enrolledStudentIds: [s1.id, s2.id],
    });
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: guarded.id,
      updates: [{ studentId: s1.id, periodKey: 'midterm', value: 15 }],
    });
    backend.updateTeachingAssignmentStudents({
      token: teacherToken,
      assignmentId: guarded.id,
      studentScope: 'selected_students',
      enrolledStudentIds: [s2.id],
    });
    expect(() =>
      backend.deleteTeachingAssignment({
        token: teacherToken,
        assignmentId: guarded.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Selecting all room students in selected_students mode stays in selected_students (Q7-A),
    // and switching explicitly back to whole_room restores dynamic sync
    const allSelected = backend.updateTeachingAssignmentStudents({
      token: teacherToken,
      assignmentId: guarded.id,
      studentScope: 'selected_students',
      enrolledStudentIds: [s1.id, s2.id, s3.id],
    });
    expect(allSelected.studentScope).toBe('selected_students');

    backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69005',
      fullName: 'นักเรียน ห้า',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 5,
      status: 'active',
    });
    expect(
      backend
        .listTeachingAssignments(teacherToken, term.id)
        .find((a) => a.id === guarded.id)?.activeStudentCount,
    ).toBe(3);

    const switchedWhole = backend.updateTeachingAssignmentStudents({
      token: teacherToken,
      assignmentId: guarded.id,
      studentScope: 'whole_room',
    });
    expect(switchedWhole.studentScope).toBe('whole_room');
    expect(switchedWhole.activeStudentCount).toBe(4);
  });
});
