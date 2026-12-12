import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupScoringScenario() {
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
  backend.createTeacher({
    token: adminToken,
    username: 'teacher2',
    fullName: 'ครูสมชาย',
    initialPassword: 'Teacher123!',
  });
  const teacher1Token = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;
  const teacher2Token = backend.login({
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

  const assignment = backend.createTeachingAssignment({
    token: teacher1Token,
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

  return {
    store,
    backend,
    adminToken,
    teacher1Token,
    teacher2Token,
    termId: term.id,
    assignmentId: assignment.id,
    s1,
    s2,
  };
}

describe('Score Entry batch save, period guards, and submission', () => {
  it('distinguishes 0 from blank, enforces Open-only writes and range guards, and enforces completeness on submit', () => {
    const {
      store,
      backend,
      adminToken,
      teacher1Token,
      teacher2Token,
      termId,
      assignmentId,
      s1,
      s2,
    } = setupScoringScenario();

    const initialDetail = backend.getTeachingAssignmentDetail(
      teacher1Token,
      assignmentId,
    );
    expect(
      initialDetail.assignment.visiblePeriods.map((p) => [p.periodKey, p.status]),
    ).toEqual([
      ['pre_midterm', 'open'],
      ['midterm', 'locked'],
    ]);
    expect(initialDetail.students[0]?.scores.post_midterm).toBeUndefined();

    expect(() =>
      backend.saveScoreBatch({
        token: teacher1Token,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'midterm', value: 10 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.saveScoreBatch({
        token: teacher1Token,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'post_midterm', value: 10 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.saveScoreBatch({
        token: teacher1Token,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 26 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      backend.saveScoreBatch({
        token: teacher2Token,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 10 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    const afterFirstSave = backend.saveScoreBatch({
      token: teacher1Token,
      assignmentId,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 0 }],
    });
    expect(afterFirstSave.students[0]?.scores.pre_midterm).toBe(0);
    expect(afterFirstSave.students[1]?.scores.pre_midterm).toBeNull();
    expect(afterFirstSave.assignment.submissionStatuses.pre_midterm).toBe('draft');

    expect(() =>
      backend.submitGradingPeriod({
        token: teacher1Token,
        assignmentId,
        periodKey: 'pre_midterm',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const afterSecondSave = backend.saveScoreBatch({
      token: teacher1Token,
      assignmentId,
      updates: [{ studentId: s2.id, periodKey: 'pre_midterm', value: 22.5 }],
    });
    expect(afterSecondSave.students[1]?.scores.pre_midterm).toBe(22.5);

    const submitted = backend.submitGradingPeriod({
      token: teacher1Token,
      assignmentId,
      periodKey: 'pre_midterm',
    });
    expect(submitted.assignment.submissionStatuses.pre_midterm).toBe('submitted');
    expect(submitted.assignment.submittedAtByPeriod.pre_midterm).toBeTruthy();
    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'SUBMIT_PERIOD_SCORES'),
    ).toBe(true);

    expect(() =>
      backend.saveScoreBatch({
        token: adminToken,
        assignmentId,
        updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 10 }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    const reEdited = backend.saveScoreBatch({
      token: teacher1Token,
      assignmentId,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 15.5 }],
    });
    expect(reEdited.assignment.submissionStatuses.pre_midterm).toBe('draft');
    expect(reEdited.assignment.submittedAtByPeriod.pre_midterm).toBeUndefined();

    backend.setGradingPeriodStatus({
      token: adminToken,
      termId,
      periodKey: 'pre_midterm',
      status: 'locked',
    });

    expect(() =>
      backend.submitGradingPeriod({
        token: teacher1Token,
        assignmentId,
        periodKey: 'pre_midterm',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
