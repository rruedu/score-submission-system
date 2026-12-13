import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import {
  createInMemorySheetStore,
  type SheetName,
  type SheetStore,
} from '../src/sheetStore.js';
import { createNodeCryptoProvider, createTestClock } from './testPorts.js';

function createInstrumentedStore() {
  const inner = createInMemorySheetStore();
  let lockCalls = 0;
  const readCounts = new Map<SheetName, number>();
  const writeCounts = new Map<SheetName, number>();

  const bump = (map: Map<SheetName, number>, name: SheetName) => {
    map.set(name, (map.get(name) ?? 0) + 1);
  };

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      lockCalls += 1;
      return inner.withLock(fn);
    },
    ensureSheet(name, headers) {
      inner.ensureSheet(name, headers);
    },
    listSheets() {
      return inner.listSheets();
    },
    getRows(name) {
      bump(readCounts, name);
      return inner.getRows(name);
    },
    getRowsOrEmpty(name) {
      bump(readCounts, name);
      return inner.getRowsOrEmpty(name);
    },
    appendRows(name, rows) {
      if (rows.length > 0) {
        bump(writeCounts, name);
      }
      inner.appendRows(name, rows);
    },
    updateRows(name, predicate, updater) {
      const updated = inner.updateRows(name, predicate, updater);
      if (updated > 0) {
        bump(writeCounts, name);
      }
      return updated;
    },
    upsertRows(name, keyFields, entries, options) {
      if (entries.length > 0) {
        bump(writeCounts, name);
      }
      inner.upsertRows(name, keyFields, entries, options);
    },
    deleteRows(name, predicate) {
      const deleted = inner.deleteRows(name, predicate);
      if (deleted > 0) {
        bump(writeCounts, name);
      }
      return deleted;
    },
  };

  return {
    store,
    getLockCalls: () => lockCalls,
    resetCounts: () => {
      readCounts.clear();
      writeCounts.clear();
    },
    readsOf: (name: SheetName) => readCounts.get(name) ?? 0,
    writesOf: (name: SheetName) => writeCounts.get(name) ?? 0,
  };
}

describe('GAS read-path lock-free and single-pass performance guarantees', () => {
  it('acquires LockService on writes while executing all pure read endpoints lock-free', () => {
    const instrumented = createInstrumentedStore();
    const backend = createBackend(
      instrumented.store,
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
    backend.createTeacher({
      token: adminAuth.token,
      username: 'teacher1',
      fullName: 'ครูสมศรี',
      initialPassword: 'Teacher123!',
    });
    const teacherAuth = backend.login({
      username: 'teacher1',
      password: 'Teacher123!',
    });
    const term = backend.createTerm({
      token: adminAuth.token,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    backend.upsertStudent({
      token: adminAuth.token,
      termId: term.id,
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    const assignment = backend.createTeachingAssignment({
      token: teacherAuth.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ท21101',
      subjectName: 'ภาษาไทย 1',
      maxScores: {
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 25,
        final: 30,
      },
    });

    const lockCallsAfterWrites = instrumented.getLockCalls();
    expect(lockCallsAfterWrites).toBeGreaterThanOrEqual(6);

    // Every pure read endpoint must NOT acquire global LockService
    backend.getSchoolProfile();
    backend.getSession(adminAuth.token);
    backend.listTerms(adminAuth.token);
    backend.listTeachers(adminAuth.token);
    backend.listStudents({ token: adminAuth.token, termId: term.id });
    backend.listAvailableRooms(adminAuth.token, term.id);
    backend.listTeachingAssignments(adminAuth.token, term.id);
    backend.getTeachingAssignmentDetail(adminAuth.token, assignment.id);
    backend.getAdminDashboard(adminAuth.token, term.id);
    backend.getConsolidatedExportData({
      token: adminAuth.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    backend.getRoomScoreReport({
      token: teacherAuth.token,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    backend.getSignatureDirectory(teacherAuth.token);
    backend.listAuditLogs({ token: adminAuth.token, limit: 50 });

    expect(instrumented.getLockCalls()).toBe(lockCallsAfterWrites);
  });

  it('batches Settings/Scores writes into 1 write and avoids N+1 rescans in export and submission', () => {
    const instrumented = createInstrumentedStore();
    const backend = createBackend(
      instrumented.store,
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
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    const s1 = backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69001',
      fullName: 'นักเรียน 1',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    const s2 = backend.upsertStudent({
      token: adminToken,
      termId: term.id,
      studentCode: '69002',
      fullName: 'นักเรียน 2',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 2,
      status: 'active',
    });

    // 1. updateSchoolProfile writes Settings at most ONCE (initial + update)
    instrumented.resetCounts();
    backend.updateSchoolProfile({
      token: adminToken,
      schoolName: 'โรงเรียนทดสอบ 1',
      logoDataUrl: null,
      directorName: 'ผอ. 1',
      directorTitle: 'ผู้อำนวยการ',
    });
    expect(instrumented.writesOf('Settings')).toBe(1);

    instrumented.resetCounts();
    backend.updateSchoolProfile({
      token: adminToken,
      schoolName: 'โรงเรียนทดสอบ 2',
      logoDataUrl: null,
      directorName: 'ผอ. 2',
      directorTitle: 'ผู้อำนวยการ',
    });
    expect(instrumented.writesOf('Settings')).toBe(1);

    // Create 5 assignments in ม.1/1
    const assignments = Array.from({ length: 5 }, (_, i) =>
      backend.createTeachingAssignment({
        token: teacherToken,
        termId: term.id,
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: `ว2110${i + 1}`,
        subjectName: `วิชา ${i + 1}`,
        maxScores: {
          pre_midterm: 25,
          midterm: 20,
          post_midterm: 25,
          final: 30,
        },
      }),
    );

    // 2. saveScoreBatch mixing existing + new student scores does 1 Scores write
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: assignments[0]!.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 20 }],
    });

    instrumented.resetCounts();
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: assignments[0]!.id,
      updates: [
        { studentId: s1.id, periodKey: 'pre_midterm', value: 22 },
        { studentId: s2.id, periodKey: 'pre_midterm', value: 24 },
      ],
    });
    expect(instrumented.writesOf('Scores')).toBe(1);

    // 3. getConsolidatedExportData across 5 assignments reads each domain sheet at most ONCE
    instrumented.resetCounts();
    const exported = backend.getConsolidatedExportData({
      token: adminToken,
      termId: term.id,
      gradeLevel: 'ม.1',
      room: '1',
    });
    expect(exported.assignments).toHaveLength(5);
    expect(instrumented.readsOf('Terms')).toBe(1);
    expect(instrumented.readsOf('PeriodControls')).toBe(1);
    expect(instrumented.readsOf('Students')).toBe(1);
    expect(instrumented.readsOf('TeachingAssignments')).toBe(1);
    expect(instrumented.readsOf('Scores')).toBe(1);
    // Users read: 1 for auth + 1 for teacher name map = at most 2 (never 5+1)
    expect(instrumented.readsOf('Users')).toBeLessThanOrEqual(2);

    // 4. submitGradingPeriod does NOT rescan Terms/PeriodControls/Students/Scores twice
    instrumented.resetCounts();
    const submitted = backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: assignments[0]!.id,
      periodKey: 'pre_midterm',
    });
    expect(submitted.assignment.submissionStatuses.pre_midterm).toBe('submitted');
    expect(instrumented.readsOf('Terms')).toBe(1);
    expect(instrumented.readsOf('PeriodControls')).toBe(1);
    expect(instrumented.readsOf('Students')).toBe(1);
    expect(instrumented.readsOf('Scores')).toBe(1);
  });
});
