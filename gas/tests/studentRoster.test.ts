import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupTermAndUsers() {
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

  return { store, backend, adminToken, teacherToken, termId: term.id };
}

describe('Central Student Roster and Bulk Import', () => {
  it('supports Admin Student CRUD, withdrawal, room discovery, and bulk import with duplicate checks', () => {
    const { store, backend, adminToken, teacherToken, termId } =
      setupTermAndUsers();

    const s1 = backend.upsertStudent({
      token: adminToken,
      termId,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });

    expect(s1.studentCode).toBe('69001');
    expect(() =>
      backend.upsertStudent({
        token: teacherToken,
        termId,
        studentCode: '69002',
        fullName: 'ห้ามครูเพิ่ม',
        gradeLevel: 'ม.1',
        room: '1',
        seatNumber: 2,
        status: 'active',
      }),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));

    const withdrawn = backend.upsertStudent({
      token: adminToken,
      studentId: s1.id,
      termId,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ ย้ายแล้ว',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'withdrawn',
    });
    expect(withdrawn.status).toBe('withdrawn');

    expect(() =>
      backend.bulkImportStudents({
        token: adminToken,
        termId,
        rows: [
          {
            studentCode: '69001',
            fullName: 'รหัสซ้ำในเทอม',
            gradeLevel: 'ม.1',
            room: '1',
            seatNumber: 2,
          },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));

    const imported = backend.bulkImportStudents({
      token: adminToken,
      termId,
      rows: [
        {
          studentCode: '69002',
          fullName: 'เด็กหญิงมานี',
          gradeLevel: 'ม.1',
          room: '1',
          seatNumber: 2,
        },
        {
          studentCode: '69003',
          fullName: 'เด็กชายปิติ',
          gradeLevel: 'ม.1',
          room: '2',
          seatNumber: 1,
        },
      ],
    });
    expect(imported.importedCount).toBe(2);

    const room1 = backend.listStudents({
      token: adminToken,
      termId,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(room1).toHaveLength(2);

    const rooms = backend.listAvailableRooms(teacherToken, termId);
    expect(rooms).toEqual([
      { gradeLevel: 'ม.1', room: '1', activeStudentCount: 1 },
      { gradeLevel: 'ม.1', room: '2', activeStudentCount: 1 },
    ]);

    expect(
      store.getRows('AuditLogs').some((r) => r.action_type === 'BULK_IMPORT_STUDENTS'),
    ).toBe(true);
  });
});
