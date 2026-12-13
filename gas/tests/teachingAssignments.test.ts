import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupScenario() {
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

  return {
    store,
    backend,
    adminToken,
    teacher1Token,
    teacher2Token,
    termId: term.id,
    s1,
    s2,
  };
}

describe('Teaching Assignment Setup and Dynamic Student Roster', () => {
  it('enforces 100-point max score sum, active term, and teacher ownership isolation', () => {
    const { backend, adminToken, teacher1Token, teacher2Token, termId } =
      setupScenario();

    expect(() =>
      backend.createTeachingAssignment({
        token: teacher1Token,
        termId,
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: 'ว21101',
        subjectName: 'วิทยาศาสตร์ 1',
        maxScores: {
          pre_midterm: 20,
          midterm: 20,
          post_midterm: 20,
          final: 20,
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const assignment = backend.createTeachingAssignment({
      token: teacher1Token,
      termId,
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

    expect(backend.listTeachingAssignments(teacher1Token, termId)).toHaveLength(1);
    expect(backend.listTeachingAssignments(teacher2Token, termId)).toHaveLength(0);

    expect(() =>
      backend.getTeachingAssignmentDetail(teacher2Token, assignment.id),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: true,
    });

    expect(() =>
      backend.createTeachingAssignment({
        token: teacher1Token,
        termId,
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: 'ว21102',
        subjectName: 'วิทยาศาสตร์ 2',
        maxScores: {
          pre_midterm: 25,
          midterm: 20,
          post_midterm: 25,
          final: 30,
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('dynamically syncs Student roster additions/withdrawals and protects max scores against locked periods and existing scores', () => {
    const { store, backend, adminToken, teacher1Token, termId, s1 } =
      setupScenario();

    const assignment = backend.createTeachingAssignment({
      token: teacher1Token,
      termId,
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

    store.appendRows('Scores', [
      {
        score_id: 'sc-1',
        assignment_id: assignment.id,
        student_id: s1.id,
        pre_midterm: '24',
        midterm: '',
        post_midterm: '',
        final: '',
        updated_at: '2026-12-12T10:00:00.000Z',
        updated_by: 'teacher1',
      },
    ]);

    backend.upsertStudent({
      token: adminToken,
      studentId: s1.id,
      termId,
      studentCode: s1.studentCode,
      fullName: s1.fullName,
      gradeLevel: s1.gradeLevel,
      room: s1.room,
      seatNumber: s1.seatNumber,
      status: 'withdrawn',
    });

    backend.upsertStudent({
      token: adminToken,
      termId,
      studentCode: '69003',
      fullName: 'เด็กชายย้ายเข้า',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 3,
      status: 'active',
    });

    const detail = backend.getTeachingAssignmentDetail(teacher1Token, assignment.id);
    expect(detail.students.map((s) => s.studentCode)).toEqual(['69002', '69003']);
    expect(store.getRows('Scores')).toHaveLength(1);

    expect(() =>
      backend.updateTeachingAssignment({
        token: teacher1Token,
        assignmentId: assignment.id,
        subjectCode: 'ว21101',
        subjectName: 'วิทยาศาสตร์ 1',
        maxScores: {
          pre_midterm: 20,
          midterm: 25,
          post_midterm: 25,
          final: 30,
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    backend.setGradingPeriodStatus({
      token: adminToken,
      termId,
      periodKey: 'pre_midterm',
      status: 'locked',
    });

    expect(() =>
      backend.updateTeachingAssignment({
        token: teacher1Token,
        assignmentId: assignment.id,
        subjectCode: 'ว21101',
        subjectName: 'วิทยาศาสตร์ 1',
        maxScores: {
          pre_midterm: 30,
          midterm: 15,
          post_midterm: 25,
          final: 30,
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const validUpdate = backend.updateTeachingAssignment({
      token: teacher1Token,
      assignmentId: assignment.id,
      subjectCode: 'ว21101-A',
      subjectName: 'วิทยาศาสตร์ปรับปรุง',
      maxScores: {
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 30,
        final: 25,
      },
    });
    expect(validUpdate.subjectCode).toBe('ว21101-A');
    expect(validUpdate.maxScores.post_midterm).toBe(30);
  });

  it('creates multi-room Teaching Assignments atomically and prevents per-teacher duplicate subjectCode in the same room (case-insensitive)', () => {
    const { store, backend, adminToken, teacher1Token, teacher2Token, termId } =
      setupScenario();

    backend.upsertStudent({
      token: adminToken,
      termId,
      studentCode: '69010',
      fullName: 'นักเรียน ห้อง 2',
      gradeLevel: 'ม.1',
      room: '2',
      seatNumber: 1,
      status: 'active',
    });
    backend.upsertStudent({
      token: adminToken,
      termId,
      studentCode: '69020',
      fullName: 'นักเรียน ม.2',
      gradeLevel: 'ม.2',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });

    const maxScores = {
      pre_midterm: 25,
      midterm: 20,
      post_midterm: 25,
      final: 30,
    };

    // Rejects empty rooms list
    expect(() =>
      backend.createTeachingAssignments({
        token: teacher1Token,
        termId,
        rooms: [],
        subjectCode: 'e21101',
        subjectName: 'ภาษาอังกฤษ 1',
        maxScores,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Batch-creates 2 rooms in one atomic call
    const created = backend.createTeachingAssignments({
      token: teacher1Token,
      termId,
      rooms: [
        { gradeLevel: 'ม.1', room: '1' },
        { gradeLevel: 'ม.1', room: '2' },
      ],
      subjectCode: 'e21101',
      subjectName: 'ภาษาอังกฤษ 1',
      maxScores,
    });
    expect(created).toHaveLength(2);
    expect(created.map((a) => `${a.gradeLevel}/${a.room}`)).toEqual([
      'ม.1/1',
      'ม.1/2',
    ]);

    // Case-insensitive duplicate in ANY room rejects atomically (ม.2/1 must NOT be partially created!)
    expect(() =>
      backend.createTeachingAssignments({
        token: teacher1Token,
        termId,
        rooms: [
          { gradeLevel: 'ม.2', room: '1' },
          { gradeLevel: 'ม.1', room: '1' },
        ],
        subjectCode: 'E21101',
        subjectName: 'ภาษาอังกฤษ 1',
        maxScores,
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    expect(store.getRows('TeachingAssignments')).toHaveLength(2);

    // Different teacher CAN create the same subjectCode in ม.1/1 (co-teaching allowed)
    const coTaught = backend.createTeachingAssignment({
      token: teacher2Token,
      termId,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'E21101',
      subjectName: 'ภาษาอังกฤษ 1',
      maxScores,
    });
    expect(coTaught.teacherId).not.toBe(created[0]?.teacherId);

    // Updating another assignment's subjectCode to collide with existing room assignment throws CONFLICT
    const otherSubject = backend.createTeachingAssignment({
      token: teacher1Token,
      termId,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'e21102',
      subjectName: 'ภาษาอังกฤษเสริม',
      maxScores,
    });
    expect(() =>
      backend.updateTeachingAssignment({
        token: teacher1Token,
        assignmentId: otherSubject.id,
        subjectCode: 'E21101',
        subjectName: 'ภาษาอังกฤษ 1',
        maxScores,
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));

    // Re-casing its own subjectCode is allowed
    const recased = backend.updateTeachingAssignment({
      token: teacher1Token,
      assignmentId: otherSubject.id,
      subjectCode: 'E21102',
      subjectName: 'ภาษาอังกฤษเสริม',
      maxScores,
    });
    expect(recased.subjectCode).toBe('E21102');
  });
});
