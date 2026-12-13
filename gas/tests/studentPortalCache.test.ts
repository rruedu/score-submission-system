import { describe, expect, it } from 'vitest';
import { createBackend } from '../src/backend.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
} from '../src/ports.js';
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

  const bump = (name: SheetName) => {
    readCounts.set(name, (readCounts.get(name) ?? 0) + 1);
  };

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      lockCalls += 1;
      return inner.withLock(fn);
    },
    ensureSheet: (name, headers) => inner.ensureSheet(name, headers),
    listSheets: () => inner.listSheets(),
    getRows(name) {
      bump(name);
      return inner.getRows(name);
    },
    getRowsOrEmpty(name) {
      bump(name);
      return inner.getRowsOrEmpty(name);
    },
    appendRows: (name, rows) => inner.appendRows(name, rows),
    updateRows: (name, predicate, updater) =>
      inner.updateRows(name, predicate, updater),
    upsertRows: (name, keyFields, entries, options) =>
      inner.upsertRows(name, keyFields, entries, options),
    deleteRows: (name, predicate) => inner.deleteRows(name, predicate),
  };

  return {
    store,
    rawStore: inner,
    getLockCalls: () => lockCalls,
    resetReads: () => readCounts.clear(),
    readsOf: (name: SheetName) => readCounts.get(name) ?? 0,
    totalReads: () =>
      [...readCounts.values()].reduce((sum, count) => sum + count, 0),
  };
}

function setupCachedSchool() {
  const tracked = createInstrumentedStore();
  const clock = createTestClock('2026-12-13T10:00:00.000Z');
  const cache = createInMemoryCacheStore(clock);
  const backend = createBackend(
    tracked.store,
    createNodeCryptoProvider(),
    clock,
    {
      cache,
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
  const teacher1 = backend.createTeacher({
    token: adminToken,
    username: 'teacher1',
    fullName: 'ครูสมศรี ใจดี',
    initialPassword: 'Teacher123!',
  });
  const teacherToken = backend.login({
    username: 'teacher1',
    password: 'Teacher123!',
  }).token;

  const term1 = backend.createTerm({
    token: adminToken,
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    activate: true,
  });
  backend.setGradingPeriodStatus({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    status: 'open',
  });
  backend.setGradingPeriodRelease({
    token: adminToken,
    termId: term1.id,
    periodKey: 'pre_midterm',
    released: true,
  });

  // Two students in ม.1/1 and one student in ม.1/2
  const s1 = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69001',
    fullName: 'นักเรียน หนึ่ง',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 1,
    status: 'active',
  });
  const s2 = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69002',
    fullName: 'นักเรียน สอง',
    gradeLevel: 'ม.1',
    room: '1',
    seatNumber: 2,
    status: 'active',
  });
  const s3 = backend.upsertStudent({
    token: adminToken,
    termId: term1.id,
    studentCode: '69003',
    fullName: 'นักเรียน สาม',
    gradeLevel: 'ม.1',
    room: '2',
    seatNumber: 1,
    status: 'active',
  });

  const room1Math = backend.createTeachingAssignment({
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
    assignmentId: room1Math.id,
    updates: [
      { studentId: s1.id, periodKey: 'pre_midterm', value: 20 },
      { studentId: s2.id, periodKey: 'pre_midterm', value: 18 },
    ],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: room1Math.id,
    periodKey: 'pre_midterm',
  });

  const room2Math = backend.createTeachingAssignment({
    token: teacherToken,
    termId: term1.id,
    gradeLevel: 'ม.1',
    room: '2',
    subjectCode: 'ค21101',
    subjectName: 'คณิตศาสตร์ 1',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
  });
  backend.saveScoreBatch({
    token: teacherToken,
    assignmentId: room2Math.id,
    updates: [{ studentId: s3.id, periodKey: 'pre_midterm', value: 22 }],
  });
  backend.submitGradingPeriod({
    token: teacherToken,
    assignmentId: room2Math.id,
    periodKey: 'pre_midterm',
  });

  // Activate s1, s2, s3
  const activateStudent = (code: string, pwd: string) => {
    const init = backend.studentLogin({ studentCode: code, password: code });
    return backend.studentChangePassword({ token: init.token, newPassword: pwd });
  };
  const auth1 = activateStudent('69001', 'Pass69001');
  const auth2 = activateStudent('69002', 'Pass69002');
  const auth3 = activateStudent('69003', 'Pass69003');

  return {
    tracked,
    clock,
    backend,
    adminToken,
    teacher1,
    teacherToken,
    term1,
    s1,
    s2,
    s3,
    room1Math,
    room2Math,
    token1: auth1.token,
    token2: auth2.token,
    token3: auth3.token,
  };
}

describe('Student Portal 5-minute CacheStore snapshots and automatic invalidation', () => {
  it('serves repeated studentLogin, studentGetSession, and room-shared studentGetScoreView lock-free with zero sheet reads on cache hits', () => {
    const { tracked, backend, token1, token2, token3 } = setupCachedSchool();

    // Warm caches with student 1 (ม.1/1) and student 3 (ม.1/2)
    const locksBeforeWarm = tracked.getLockCalls();
    backend.studentLogin({ studentCode: '69001', password: 'Pass69001' });
    backend.studentGetScoreView({ token: token1 });
    backend.studentGetScoreView({ token: token3 });
    expect(tracked.getLockCalls()).toBe(locksBeforeWarm);

    // Classmate student 2 (same room ม.1/1!) shares the warmed room score snapshot:
    // zero reads of TeachingAssignments, Users, Scores, Terms, or PeriodControls.
    tracked.resetReads();
    const locksBeforeClassmate = tracked.getLockCalls();

    const login2 = backend.studentLogin({
      studentCode: '69002',
      password: 'Pass69002',
    });
    expect(login2.student.studentCode).toBe('69002');
    const view2First = backend.studentGetScoreView({ token: token2 });
    expect(view2First.assignments[0]?.periods.pre_midterm).toMatchObject({
      value: 18,
    });
    expect(tracked.getLockCalls()).toBe(locksBeforeClassmate);
    expect(tracked.readsOf('Terms')).toBe(0);
    expect(tracked.readsOf('PeriodControls')).toBe(0);
    expect(tracked.readsOf('TeachingAssignments')).toBe(0);
    expect(tracked.readsOf('Users')).toBe(0);
    expect(tracked.readsOf('Scores')).toBe(0);

    // Subsequent hot reads across all 3 students hit cache with ZERO sheet reads and ZERO locks
    tracked.resetReads();
    const locksBeforeHot = tracked.getLockCalls();

    const sess2 = backend.studentGetSession(token2);
    expect(sess2.studentCode).toBe('69002');

    const view1 = backend.studentGetScoreView({ token: token1 });
    const view2 = backend.studentGetScoreView({ token: token2 });
    const view3 = backend.studentGetScoreView({ token: token3 });

    expect(view1.assignments[0]?.periods.pre_midterm).toMatchObject({ value: 20 });
    expect(view2.assignments[0]?.periods.pre_midterm).toMatchObject({ value: 18 });
    expect(view3.assignments[0]?.periods.pre_midterm).toMatchObject({ value: 22 });

    expect(tracked.getLockCalls()).toBe(locksBeforeHot);
    expect(tracked.totalReads()).toBe(0);

    // Prototype property names as studentCode must cleanly return INVALID_CREDENTIALS, never crash
    expect(() =>
      backend.studentLogin({ studentCode: 'toString', password: 'toString' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    expect(() =>
      backend.studentLogin({
        studentCode: 'constructor',
        password: 'constructor',
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
  });

  it('invalidates affected caches immediately across all app mutations while preserving untouched room caches', () => {
    const {
      tracked,
      backend,
      adminToken,
      teacherToken,
      term1,
      s1,
      room1Math,
      token1,
      token3,
    } = setupCachedSchool();

    // Warm caches for both rooms
    backend.studentGetScoreView({ token: token1 });
    backend.studentGetScoreView({ token: token3 });

    // 1. saveScoreBatch on room 1 invalidates room 1 immediately (reverts submitted period to pending),
    // while room 2 remains cached; submitGradingPeriod then makes the updated score visible immediately.
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: room1Math.id,
      updates: [{ studentId: s1.id, periodKey: 'pre_midterm', value: 24 }],
    });
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.periods
        .pre_midterm,
    ).toEqual({ status: 'pending', maxScore: 25 });

    tracked.resetReads();
    expect(
      backend.studentGetScoreView({ token: token3 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ value: 22 });
    expect(tracked.totalReads()).toBe(0);

    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: room1Math.id,
      periodKey: 'pre_midterm',
    });
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ status: 'submitted', value: 24 });

    // 2. createTeachingAssignment + submitGradingPeriod + updateTeachingAssignment + deleteTeachingAssignment
    const createdSci = backend.createTeachingAssignment({
      token: teacherToken,
      termId: term1.id,
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    expect(backend.studentGetScoreView({ token: token1 }).assignments).toHaveLength(2);

    backend.updateTeachingAssignment({
      token: teacherToken,
      assignmentId: createdSci.id,
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์พื้นฐาน 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    });
    expect(
      backend
        .studentGetScoreView({ token: token1 })
        .assignments.find((a) => a.assignmentId === createdSci.id)?.subjectName,
    ).toBe('วิทยาศาสตร์พื้นฐาน 1');

    backend.deleteTeachingAssignment({
      token: teacherToken,
      assignmentId: createdSci.id,
    });
    expect(backend.studentGetScoreView({ token: token1 }).assignments).toHaveLength(1);

    // 3. createTeachingAssignments (multi-room) invalidates both rooms
    const multiRoom = backend.createTeachingAssignments({
      token: teacherToken,
      termId: term1.id,
      rooms: [
        { gradeLevel: 'ม.1', room: '1' },
        { gradeLevel: 'ม.1', room: '2' },
      ],
      subjectCode: 'อ21101',
      subjectName: 'ภาษาอังกฤษ 1',
      maxScores: { pre_midterm: 20, midterm: 20, post_midterm: 30, final: 30 },
    });
    expect(backend.studentGetScoreView({ token: token1 }).assignments).toHaveLength(2);
    expect(backend.studentGetScoreView({ token: token3 }).assignments).toHaveLength(2);

    // submitGradingPeriod transitions pending -> submitted immediately
    backend.saveScoreBatch({
      token: teacherToken,
      assignmentId: multiRoom[1]!.id,
      updates: [
        {
          studentId: backend
            .listStudents({ token: adminToken, termId: term1.id, gradeLevel: 'ม.1', room: '2' })[0]!
            .id,
          periodKey: 'pre_midterm',
          value: 19,
        },
      ],
    });
    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: multiRoom[1]!.id,
      periodKey: 'pre_midterm',
    });
    expect(
      backend
        .studentGetScoreView({ token: token3 })
        .assignments.find((a) => a.subjectCode === 'อ21101')?.periods.pre_midterm,
    ).toMatchObject({ status: 'submitted', value: 19 });

    // 4. setGradingPeriodRelease invalidates terms/release cache immediately
    backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      released: false,
    });
    expect(
      backend.studentGetScoreView({ token: token1 }).releasedPeriodKeys,
    ).toEqual([]);
    backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      released: true,
    });
    expect(
      backend.studentGetScoreView({ token: token1 }).releasedPeriodKeys,
    ).toEqual(['pre_midterm']);

    // 5. upsertStudent + bulkImportStudents immediately reflect in login/view
    backend.upsertStudent({
      token: adminToken,
      studentId: s1.id,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'นักเรียน หนึ่ง แก้ไขชื่อ',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    expect(backend.studentGetScoreView({ token: token1 }).student.fullName).toBe(
      'นักเรียน หนึ่ง แก้ไขชื่อ',
    );

    backend.bulkImportStudents({
      token: adminToken,
      termId: term1.id,
      rows: [
        {
          studentCode: '69009',
          fullName: 'นักเรียน นำเข้า',
          gradeLevel: 'ม.1',
          room: '1',
          seatNumber: 9,
        },
      ],
    });
    expect(
      backend.studentLogin({ studentCode: '69009', password: '69009' }).student
        .fullName,
    ).toBe('นักเรียน นำเข้า');

    // 6. createTerm + copyStudentsFromTerm + setActiveTerm invalidate terms & roster caches independently
    const term2 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '2',
      displayLabel: '2/2569',
      activate: false,
    });
    backend.copyStudentsFromTerm({
      token: adminToken,
      sourceTermId: term1.id,
      targetTermId: term2.id,
    });
    // Before setActiveTerm, createTerm + copyStudentsFromTerm must already expose 2/2569 in availableTerms
    expect(
      backend
        .studentGetScoreView({ token: token1 })
        .availableTerms.map((term) => term.displayLabel),
    ).toContain('2/2569');

    backend.setActiveTerm({ token: adminToken, termId: term2.id });
    expect(
      backend.studentGetScoreView({ token: token1 }).selectedTerm.displayLabel,
    ).toBe('2/2569');

    // 7. studentChangePassword & resetStudentPassword invalidate student credentials cache immediately
    const rotated = backend.studentChangePassword({
      token: token1,
      currentPassword: 'Pass69001',
      newPassword: 'RotatedPass1',
    });
    expect(() => backend.studentGetSession(token1)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
    expect(backend.studentGetSession(rotated.token).studentCode).toBe('69001');

    backend.resetStudentPassword({ token: adminToken, studentCode: '69001' });
    expect(() => backend.studentGetSession(rotated.token)).toThrowError(
      expect.objectContaining({ code: 'UNAUTHORIZED' }),
    );
  });

  it('invalidates cached room snapshots immediately when Admin updates a teacher fullName', () => {
    const { backend, adminToken, teacher1, token1, token3 } =
      setupCachedSchool();

    // Warm both ม.1/1 and ม.1/2 room caches
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.teacherName,
    ).toBe('ครูสมศรี ใจดี');
    expect(
      backend.studentGetScoreView({ token: token3 }).assignments[0]?.teacherName,
    ).toBe('ครูสมศรี ใจดี');

    // Admin renames teacher1 -> both affected rooms must reflect the new name immediately
    backend.updateTeacher({
      token: adminToken,
      teacherId: teacher1.id,
      fullName: 'ครูสมศรี ใจดีมาก',
      status: 'active',
    });

    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.teacherName,
    ).toBe('ครูสมศรี ใจดีมาก');
    expect(
      backend.studentGetScoreView({ token: token3 }).assignments[0]?.teacherName,
    ).toBe('ครูสมศรี ใจดีมาก');
  });

  it('expires cached snapshots after 5 minutes so direct manual Google Sheets edits self-heal', () => {
    const { tracked, clock, backend, s1, room1Math, token1 } =
      setupCachedSchool();

    // Warm cache (value = 20)
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ value: 20 });

    // Simulate a direct manual edit in Google Sheets bypassing the app (20 -> 25)
    tracked.rawStore.updateRows(
      'Scores',
      (row) => row.assignment_id === room1Math.id && row.student_id === s1.id,
      (row) => ({ ...row, pre_midterm: '25' }),
    );

    // At 4 minutes -> still served from 5-minute cache (20)
    clock.advanceMinutes(4);
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ value: 20 });

    // At 5 minutes -> cache expired, reloads fresh value (25) from Sheets
    clock.advanceMinutes(1);
    expect(
      backend.studentGetScoreView({ token: token1 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ value: 25 });
  });

  it('reads each Student Portal cache key at most once per studentGetScoreView (4 RPCs with released periods, 3 when none released)', () => {
    const tracked = createInstrumentedStore();
    const clock = createTestClock('2026-12-13T10:00:00.000Z');
    const rawCache = createInMemoryCacheStore(clock);
    const cacheGetKeys: string[] = [];
    const instrumentedCache = {
      get(key: string) {
        cacheGetKeys.push(key);
        return rawCache.get(key);
      },
      put: rawCache.put.bind(rawCache),
      remove: rawCache.remove.bind(rawCache),
    };

    const backend = createBackend(
      tracked.store,
      createNodeCryptoProvider(),
      clock,
      {
        cache: instrumentedCache,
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
    const term1 = backend.createTerm({
      token: adminToken,
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      activate: true,
    });
    backend.setGradingPeriodStatus({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      status: 'open',
    });
    const student = backend.upsertStudent({
      token: adminToken,
      termId: term1.id,
      studentCode: '69001',
      fullName: 'นักเรียน หนึ่ง',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });
    const math = backend.createTeachingAssignment({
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
      assignmentId: math.id,
      updates: [{ studentId: student.id, periodKey: 'pre_midterm', value: 20 }],
    });
    backend.submitGradingPeriod({
      token: teacherToken,
      assignmentId: math.id,
      periodKey: 'pre_midterm',
    });
    const init = backend.studentLogin({
      studentCode: '69001',
      password: '69001',
    });
    const active = backend.studentChangePassword({
      token: init.token,
      newPassword: 'StudentPass1',
    });

    // 1. No periods released yet: warm cache then measure hot read (exactly 3 cache.get RPCs)
    backend.studentGetScoreView({ token: active.token });
    cacheGetKeys.length = 0;
    tracked.resetReads();
    const emptyView = backend.studentGetScoreView({ token: active.token });
    expect(emptyView.releasedPeriodKeys).toEqual([]);
    expect(tracked.totalReads()).toBe(0);
    expect(cacheGetKeys).toHaveLength(3);
    expect(new Set(cacheGetKeys).size).toBe(3);

    // 2. Release pre_midterm: warm room cache then measure hot read (exactly 4 cache.get RPCs)
    backend.setGradingPeriodRelease({
      token: adminToken,
      termId: term1.id,
      periodKey: 'pre_midterm',
      released: true,
    });
    backend.studentGetScoreView({ token: active.token });
    cacheGetKeys.length = 0;
    tracked.resetReads();
    const fullView = backend.studentGetScoreView({ token: active.token });
    expect(fullView.assignments[0]?.periods.pre_midterm).toMatchObject({
      status: 'submitted',
      value: 20,
    });
    expect(tracked.totalReads()).toBe(0);
    expect(cacheGetKeys).toHaveLength(4);
    expect(new Set(cacheGetKeys).size).toBe(4);
  });

  it('evicts both old and new student roster buckets on studentCode rename and avoids room eviction on override unlock changes', () => {
    const {
      tracked,
      backend,
      adminToken,
      term1,
      s1,
      room1Math,
      token1,
      token2,
    } = setupCachedSchool();

    // Warm caches for s1 (69001) and s2 (69002) in room ม.1/1
    backend.studentGetScoreView({ token: token1 });
    backend.studentGetScoreView({ token: token2 });

    // Toggling per-assignment override unlock must NOT evict Student Portal room cache
    backend.setPeriodOverrideUnlock({
      token: adminToken,
      assignmentId: room1Math.id,
      periodKey: 'midterm',
      unlocked: true,
    });
    tracked.resetReads();
    expect(
      backend.studentGetScoreView({ token: token2 }).assignments[0]?.periods
        .pre_midterm,
    ).toMatchObject({ value: 18 });
    expect(tracked.totalReads()).toBe(0);

    // Renaming studentCode 69001 -> 69999 must immediately evict BOTH old and new buckets
    backend.upsertStudent({
      token: adminToken,
      studentId: s1.id,
      termId: term1.id,
      studentCode: '69999',
      fullName: 'นักเรียน หนึ่ง เปลี่ยนรหัส',
      gradeLevel: 'ม.1',
      room: '1',
      seatNumber: 1,
      status: 'active',
    });

    // Old code 69001 is no longer valid in the cache
    expect(() =>
      backend.studentLogin({ studentCode: '69001', password: 'Pass69001' }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));

    // New code 69999 immediately resolves to the renamed student
    expect(
      backend.studentLogin({ studentCode: '69999', password: '69999' }).student
        .fullName,
    ).toBe('นักเรียน หนึ่ง เปลี่ยนรหัส');
  });
});
