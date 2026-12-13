import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import { createInMemorySheetStore } from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function setupWithAdmin() {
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
  const adminAuth = backend.login({
    username: 'admin',
    password: 'AdminPassword1!',
  });
  return { store, backend, adminToken: adminAuth.token };
}

describe('Admin Teacher account management and bulk import', () => {
  it('allows Admin to create, list, edit, disable (invalidating sessions), and reset password for Teachers', () => {
    const { store, backend, adminToken } = setupWithAdmin();

    const created = backend.createTeacher({
      token: adminToken,
      username: 'teacher1',
      fullName: 'ครูสมศรี ใจดี',
      initialPassword: 'Teacher123!',
    });

    expect(created.username).toBe('teacher1');
    expect(created.status).toBe('active');
    expect(backend.listTeachers(adminToken)).toHaveLength(1);

    const teacherAuth = backend.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });

    expect(() => backend.listTeachers(teacherAuth.token)).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );

    const updated = backend.updateTeacher({
      token: adminToken,
      teacherId: created.id,
      fullName: 'ครูสมศรี ใจดีมาก',
      status: 'disabled',
    });
    expect(updated.status).toBe('disabled');
    expect(updated.fullName).toBe('ครูสมศรี ใจดีมาก');

    expect(() => backend.getSession(teacherAuth.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    backend.updateTeacher({
      token: adminToken,
      teacherId: created.id,
      fullName: 'ครูสมศรี ใจดีมาก',
      status: 'active',
    });

    const activeTeacherSession = backend.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });

    // Trigger 5-attempt lockout before Admin resets teacher password
    for (let i = 0; i < 4; i += 1) {
      expect(() =>
        backend.login({ username: 'teacher1', password: 'wrong' }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }
    expect(() =>
      backend.login({ username: 'teacher1', password: 'wrong' }),
    ).toThrowError(expect.objectContaining({ code: 'RATE_LIMITED' }));

    backend.resetTeacherPassword({
      token: adminToken,
      teacherId: created.id,
      newPassword: 'ResetPassword99!',
    });

    expect(() => backend.getSession(activeTeacherSession.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );

    const relogin = backend.login({
      username: 'teacher1',
      password: 'ResetPassword99!',
    });
    expect(relogin.account.fullName).toBe('ครูสมศรี ใจดีมาก');

    const auditActions = store
      .getRows('AuditLogs')
      .map((row) => row.action_type);
    expect(auditActions).toContain('CREATE_TEACHER');
    expect(auditActions).toContain('UPDATE_TEACHER');
    expect(auditActions).toContain('RESET_TEACHER_PASSWORD');
  });

  it('rejects duplicate usernames and supports atomic bulk Teacher import', () => {
    const { backend, adminToken } = setupWithAdmin();

    backend.createTeacher({
      token: adminToken,
      username: 'teacher1',
      fullName: 'ครูคนที่ 1',
      initialPassword: 'Teacher123!',
    });

    expect(() =>
      backend.bulkImportTeachers({
        token: adminToken,
        rows: [
          { username: 'teacher2', fullName: 'ครูคนที่ 2', password: 'Pass1234' },
          { username: 'teacher1', fullName: 'ซ้ำกับที่มีอยู่', password: 'Pass1234' },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));

    expect(backend.listTeachers(adminToken)).toHaveLength(1);

    const imported = backend.bulkImportTeachers({
      token: adminToken,
      rows: [
        { username: 'teacher2', fullName: 'ครูคนที่ 2', password: 'Pass1234' },
        { username: 'teacher3', fullName: 'ครูคนที่ 3', password: 'Pass5678' },
      ],
    });
    expect(imported.importedCount).toBe(2);
    expect(backend.listTeachers(adminToken)).toHaveLength(3);
  });
});
