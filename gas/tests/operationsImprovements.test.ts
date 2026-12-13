import { AUTH_LIMITS } from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupWorkspace() {
  const store = createInMemorySheetStore();
  const clock = createTestClock('2026-06-01T08:00:00.000Z');
  const backend = createBackend(store, createNodeCryptoProvider(), clock);
  backend.setupWorkbook({
    initialAdminUsername: 'admin',
    initialAdminPassword: 'AdminPassword1!',
    initialAdminFullName: 'ฝ่ายวิชาการ',
  });
  const adminToken = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  }).token;
  const t1 = backend.createTeacher({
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

  const term1 = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  const s1 = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69001',
    fullName: 'เด็กชายกิตติ',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69002',
    fullName: 'เด็กหญิงย้ายออก',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'withdrawn',
  });
  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });

  return {
    store,
    clock,
    backend,
    adminToken,
    teacher1Token,
    teacher2Token,
    teacher1Id: t1.id,
    term1,
    s1,
  };
}

describe('Operational improvements (delete assignment, shared room advisors, copy students, audit logs, session cleanup)', () => {
  it('allows owning Teacher to delete an active-term Teaching Assignment only when no numeric scores or submitted periods exist', () => {
    const { store, backend, adminToken, teacher1Token, teacher2Token, term1, s1 } =
      setupWorkspace();

    const maxScores = {
      pre_midterm: 25,
      midterm: 20,
      post_midterm: 25,
      final: 30,
    };

    const a1 = backend.createTeachingAssignment({
      token: teacher1Token,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์ 1',
      maxScores,
    });

    // Non-owning teacher & admin cannot delete
    expect(() =>
      backend.deleteTeachingAssignment({
        token: teacher2Token,
        assignmentId: a1.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() =>
      backend.deleteTeachingAssignment({
        token: adminToken,
        assignmentId: a1.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    // Enter 0 -> cannot delete because 0 is a valid numeric Score Entry
    backend.saveScoreBatch({
      token: teacher1Token,
      assignmentId: a1.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 0 }],
    });
    expect(() =>
      backend.deleteTeachingAssignment({
        token: teacher1Token,
        assignmentId: a1.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Clear back to blank -> empty Scores row exists, deletion now allowed & cleans up empty score row
    backend.saveScoreBatch({
      token: teacher1Token,
      assignmentId: a1.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: null }],
    });
    backend.deleteTeachingAssignment({
      token: teacher1Token,
      assignmentId: a1.id,
    });
    expect(backend.listTeachingAssignments(teacher1Token, term1.id)).toHaveLength(0);
    expect(store.getRows('Scores')).toHaveLength(0);
    expect(
      store
        .getRows('AuditLogs')
        .some((l) => l.action_type === 'DELETE_TEACHING_ASSIGNMENT'),
    ).toBe(true);
  });

  it('persists shared Room Advisors in lazy RoomAdvisors tab writable by Teacher and Admin and returned by getRoomScoreReport', () => {
    const { store, backend, adminToken, teacher1Token, teacher1Id, term1 } =
      setupWorkspace();

    // Works cleanly before RoomAdvisors tab exists
    const initialReport = backend.getRoomScoreReport({
      token: teacher1Token,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(initialReport.advisors).toEqual({
      advisor1TeacherId: '',
      advisor1Name: '',
      advisor2TeacherId: '',
      advisor2Name: '',
    });

    // Teacher saves advisors for ม.1/1
    const saved = backend.updateRoomAdvisors({
      token: teacher1Token,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
      advisor1TeacherId: teacher1Id,
      advisor1Name: '',
      advisor2TeacherId: '',
      advisor2Name: 'ครูพิเศษ ทดสอบ',
    });
    expect(saved.advisor1TeacherId).toBe(teacher1Id);
    expect(saved.advisor2Name).toBe('ครูพิเศษ ทดสอบ');

    // Admin sees the exact same advisors in getRoomScoreReport
    const adminReport = backend.getRoomScoreReport({
      token: adminToken,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(adminReport.advisors).toEqual(saved);

    // Updating overwrites in-place (still 1 row in RoomAdvisors)
    backend.updateRoomAdvisors({
      token: adminToken,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
      advisor1TeacherId: '',
      advisor1Name: 'ครูที่ปรึกษาใหม่',
      advisor2TeacherId: '',
      advisor2Name: '',
    });
    expect(store.getRows('RoomAdvisors')).toHaveLength(1);

    // Past (inactive) term cannot update RoomAdvisors (read-only rule)
    backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    expect(() =>
      backend.updateRoomAdvisors({
        token: adminToken,
        termId: term1.id,
        gradeLevel: 'ม.1',
        room: '1',
        advisor1TeacherId: '',
        advisor1Name: 'พยายามแก้ภาคเรียนเก่า',
        advisor2TeacherId: '',
        advisor2Name: '',
      }),
    ).toThrow(/ภาคเรียนเก่า/);
  });

  it('copies only active students across Academic Terms while skipping existing studentCodes', () => {
    const { backend, adminToken, teacher1Token, term1 } = setupWorkspace();

    const term2 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });
    backend.upsertStudent({
      token: adminToken,
      termId: term1.id,
      studentCode: '69003',
      fullName: 'เด็กชายปิติ',
      gradeLevel: 'ม.1',
      room: '2',
      seatNumber: 1,
      status: 'active',
    });
    // Pre-existing student in term2 with code 69001 should be skipped
    backend.upsertStudent({
      token: adminToken,
      termId: term2.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ (มีแล้ว)',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });

    expect(() =>
      backend.copyStudentsFromTerm({
        token: teacher1Token,
        sourceTermId: term1.id,
        targetTermId: term2.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    expect(() =>
      backend.copyStudentsFromTerm({
        token: adminToken,
        sourceTermId: term1.id,
        targetTermId: term1.id,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const result = backend.copyStudentsFromTerm({
      token: adminToken,
      sourceTermId: term1.id,
      targetTermId: term2.id,
    });
    // 69001 skipped (duplicate), 69002 ignored (withdrawn), 69003 copied!
    expect(result).toEqual({ copiedCount: 1, skippedCount: 1 });
    const term2Students = backend.listStudents({
      token: adminToken,
      termId: term2.id,
    });
    expect(term2Students.map((s) => s.studentCode)).toEqual(['69001', '69003']);
  });

  it('lists Audit Logs newest-first for Admin only and purges expired Sessions on login', () => {
    const { store, clock, backend, adminToken, teacher1Token } =
      setupWorkspace();

    expect(() =>
      backend.listAuditLogs({ token: teacher1Token }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    const logs = backend.listAuditLogs({ token: adminToken, limit: 10 });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]?.actorName).toBe('ฝ่ายวิชาการ');
    // Newest-first ordering
    for (let i = 1; i < logs.length; i += 1) {
      expect(logs[i - 1]!.createdAt >= logs[i]!.createdAt).toBe(true);
    }

    // Advance past session expiration so all 3 existing sessions expire
    expect(store.getRows('Sessions')).toHaveLength(3);
    clock.advanceMinutes(AUTH_LIMITS.SESSION_DURATION_MS / 60_000 + 5);

    // Next login automatically purges the 3 expired sessions and leaves only the 1 fresh session
    backend.login({ username: 'admin', password: 'AdminPassword1!' });
    expect(store.getRows('Sessions')).toHaveLength(1);
  });
});
