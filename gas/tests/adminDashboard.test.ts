import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupSchoolScenario() {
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

  const term = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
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

  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });

  const a1 = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term.id,
    gradeLevel: 'ม.1',
    room: '1',
    subjectCode: 'ว21101',
    subjectName: 'วิทยาศาสตร์ 1',
    maxScores: {
      pre_midterm: 25,
      midterm: 20,
      post_midterm: 25,
      final: 30,
    },
  });

  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: a1.id,
    updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 20 }],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: a1.id,
    periodKey: 'pre_midterm',
  });

  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term.id,
    periodKey: 'pre_midterm',
    status: 'locked',
  });

  return {
    store,
    backend,
    adminToken,
    teacherToken,
    termId: term.id,
    assignmentId: a1.id,
    s1,
  };
}

describe('Admin Submission Dashboard, Override Unlock, and Consolidated Export', () => {
  it('aggregates completion counts, honors per-assignment override unlock over global locks, and restricts access to Admins', () => {
    const {
      store,
      backend,
      adminToken,
      teacherToken,
      termId,
      assignmentId,
      s1,
    } = setupSchoolScenario();

    expect(() => backend.getAdminDashboard(teacherToken, termId)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
    expect(() =>
      backend.setPeriodOverrideUnlock({
        token: teacherToken,
        assignmentId,
        periodKey: 'pre_midterm',
        unlocked: true,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    const dash = backend.getAdminDashboard(adminToken, termId);
    expect(dash.items).toHaveLength(1);
    expect(dash.items[0]?.assignment.submissionStatuses.pre_midterm).toBe(
      'submitted',
    );
    expect(dash.items[0]?.completionByPeriod.pre_midterm).toEqual({
      enteredCount: 1,
      totalActiveCount: 1,
    });

    // Global lock prevents teacher edit
    expect(() =>
      backend.saveScoreBatch({
        token: teacherToken,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 21 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Admin grants override unlock
    const unlocked = backend.setPeriodOverrideUnlock({
      token: adminToken,
      assignmentId,
      periodKey: 'pre_midterm',
      unlocked: true,
    });
    expect(
      unlocked.visiblePeriods.find((p) => p.periodKey === 'pre_midterm')?.status,
    ).toBe('open');
    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'SET_PERIOD_OVERRIDE'),
    ).toBe(true);

    // Teacher can now edit and save again
    const edited = backend.saveScoreBatch({
      token: teacherToken,
      assignmentId,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 22 }],
    });
    expect(edited.students[0]?.scores.pre_midterm).toBe(22);

    // Past terms stay locked even if override flag was true
    backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    const pastDetail = backend.getTeachingAssignmentDetail(
      teacherToken,
      assignmentId,
    );
    expect(
      pastDetail.assignment.visiblePeriods.find(
        (p) => p.periodKey === 'pre_midterm',
      )?.status,
    ).toBe('locked');

    const exported = backend.getConsolidatedExportData({
      token: adminToken,
      termId,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(exported.assignments).toHaveLength(1);
    expect(exported.assignments[0]?.students[0]?.scores.pre_midterm).toBe(22);
  });
});
