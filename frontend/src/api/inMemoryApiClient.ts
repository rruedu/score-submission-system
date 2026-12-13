import {
  AUTH_LIMITS,
  ApiError,
  DEFAULT_DIRECTOR_TITLE,
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  validateSchoolLogoDataUrl,
  validateSignatureDataUrl,
  type AcademicTerm,
  type AccountRole,
  type AdminAssignmentRow,
  type AdminDashboardData,
  type ApiClient,
  type AuthenticatedAccount,
  type ConsolidatedExportData,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type OverrideUnlocksByPeriod,
  type PeriodCompletionCount,
  type RoomOption,
  type RoomScoreReportAssignment,
  type RoomScoreReportData,
  type RoomScoreReportStudent,
  type SchoolProfile,
  type ScoreValuesByPeriod,
  type SignatureDirectory,
  type StudentRecord,
  type StudentScoreRow,
  type SubmissionStatusByPeriod,
  type SubmittedAtByPeriod,
  type TeacherAccountSummary,
  type TeacherSignatureEntry,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type VisiblePeriodInfo,
} from '@shared/index.js';

export interface SeedAccount {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: AccountRole;
  active?: boolean;
}

export interface InMemoryApiOptions {
  now?: () => number;
}

export function createInMemoryApiClient(
  seedAccounts: readonly SeedAccount[] = [],
  options: InMemoryApiOptions = {},
): ApiClient {
  const now = options.now ?? (() => Date.now());
  const nowIso = () => new Date(now()).toISOString();

  const accounts = new Map<
    string,
    SeedAccount & { active: boolean; createdAt: string; updatedAt: string }
  >();
  for (const account of seedAccounts) {
    const timestamp = nowIso();
    accounts.set(account.username, {
      ...account,
      active: account.active ?? true,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  const sessions = new Map<string, { username: string; expiresAtMs: number }>();
  const terms: AcademicTerm[] = [];
  const students: StudentRecord[] = [];
  interface StoredAssignment {
    id: string;
    termId: string;
    teacherId: string;
    teacherName: string;
    gradeLevel: string;
    room: string;
    subjectCode: string;
    subjectName: string;
    maxScores: MaxScoresByPeriod;
    overrideUnlocks: OverrideUnlocksByPeriod;
    submissionStatuses: SubmissionStatusByPeriod;
    submittedAtByPeriod: SubmittedAtByPeriod;
    createdAt: string;
    updatedAt: string;
  }
  const assignments: StoredAssignment[] = [];
  const scoreMap = new Map<string, ScoreValuesByPeriod>();
  let schoolProfile: SchoolProfile = {
    schoolName: '',
    logoDataUrl: null,
    directorName: '',
    directorTitle: DEFAULT_DIRECTOR_TITLE,
  };
  let directorSignatureDataUrl: string | null = null;
  const teacherSignatures = new Map<string, string | null>();
  let idCounter = 0;

  const scoreKey = (assignmentId: string, studentId: string) =>
    `${assignmentId}::${studentId}`;

  const computeVisiblePeriods = (
    term: AcademicTerm,
    assignment: StoredAssignment,
  ): VisiblePeriodInfo[] => {
    const visible: VisiblePeriodInfo[] = [];
    for (const periodKey of GRADING_PERIOD_ORDER) {
      const global =
        term.periodControls.find((p) => p.periodKey === periodKey)?.status ??
        'hidden';
      if (global === 'hidden') {
        continue;
      }
      let effective: Exclude<GradingPeriodStatus, 'hidden'> = global;
      if (!term.isActive) {
        effective = 'locked';
      } else if (assignment.overrideUnlocks[periodKey]) {
        effective = 'open';
      }
      visible.push({
        periodKey,
        status: effective,
        maxScore: assignment.maxScores[periodKey],
        submissionStatus: assignment.submissionStatuses[periodKey],
        submittedAt: assignment.submittedAtByPeriod[periodKey],
      });
    }
    return visible;
  };

  const toAssignmentSummary = (
    assignment: StoredAssignment,
  ): TeachingAssignmentSummary => {
    const term = terms.find((t) => t.id === assignment.termId)!;
    const activeStudentCount = students.filter(
      (s) =>
        s.termId === assignment.termId &&
        s.gradeLevel === assignment.gradeLevel &&
        s.room === assignment.room &&
        s.status === 'active',
    ).length;
    return {
      ...structuredClone(assignment),
      visiblePeriods: computeVisiblePeriods(term, assignment),
      activeStudentCount,
    };
  };

  const validateMaxSum = (maxScores: MaxScoresByPeriod) => {
    let sum = 0;
    for (const k of GRADING_PERIOD_ORDER) {
      const v = maxScores[k];
      if (!Number.isFinite(v) || v < 0) {
        throw new ApiError('VALIDATION_ERROR', 'คะแนนเต็มต้องไม่ติดลบ');
      }
      sum += v;
    }
    if (Math.abs(sum - 100) > 1e-6) {
      throw new ApiError(
        'VALIDATION_ERROR',
        `ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100 (ปัจจุบันรวมได้ ${sum})`,
      );
    }
  };
  const nextId = (prefix: string) => {
    idCounter += 1;
    return `${prefix}_${idCounter}`;
  };

  const requireAccountByToken = (token: string) => {
    const session = sessions.get(token);
    if (!session) {
      throw new ApiError('UNAUTHORIZED', 'เซสชันไม่ถูกต้องหรือหมดอายุ');
    }
    if (session.expiresAtMs <= now()) {
      sessions.delete(token);
      throw new ApiError('UNAUTHORIZED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }

    const account = accounts.get(session.username);
    if (!account) {
      throw new ApiError('UNAUTHORIZED', 'ไม่พบข้อมูลบัญชี');
    }
    if (!account.active) {
      throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
    }
    return account;
  };

  const requireAdmin = (token: string) => {
    const account = requireAccountByToken(token);
    if (account.role !== 'admin') {
      throw new ApiError('FORBIDDEN', 'เฉพาะแอดมินเท่านั้นที่ดำเนินการนี้ได้');
    }
    return account;
  };

  const toAccount = (account: SeedAccount): AuthenticatedAccount => ({
    id: account.id,
    username: account.username,
    fullName: account.fullName,
    role: account.role,
  });

  const toTeacherSummary = (
    account: SeedAccount & {
      active: boolean;
      createdAt: string;
      updatedAt: string;
    },
  ): TeacherAccountSummary => ({
    id: account.id,
    username: account.username,
    fullName: account.fullName,
    status: account.active ? 'active' : 'disabled',
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  });

  const findAccountById = (id: string) => {
    for (const acc of accounts.values()) {
      if (acc.id === id) {
        return acc;
      }
    }
    return undefined;
  };

  return {
    async login(input) {
      const account = accounts.get(input.username.trim());
      if (!account || account.password !== input.password) {
        throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      if (!account.active) {
        throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
      }
      const token = nextId('mem_token');
      const expiresAtMs = now() + AUTH_LIMITS.SESSION_DURATION_MS;
      sessions.set(token, { username: account.username, expiresAtMs });
      return {
        token,
        expiresAt: new Date(expiresAtMs).toISOString(),
        account: toAccount(account),
      };
    },

    async getSession(token) {
      return toAccount(requireAccountByToken(token));
    },

    async logout(token) {
      sessions.delete(token);
    },

    async changePassword(input) {
      const account = requireAccountByToken(input.token);
      if (account.password !== input.currentPassword) {
        throw new ApiError('INVALID_CREDENTIALS', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
      }
      if (input.newPassword.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
        throw new ApiError(
          'VALIDATION_ERROR',
          `รหัสผ่านใหม่ต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
        );
      }
      account.password = input.newPassword;
      account.updatedAt = nowIso();
    },

    async listTeachers(token) {
      requireAdmin(token);
      return [...accounts.values()]
        .filter((acc) => acc.role === 'teacher')
        .map(toTeacherSummary);
    },

    async createTeacher(input) {
      requireAdmin(input.token);
      const username = input.username.trim();
      const fullName = input.fullName.trim();
      if (!username || !fullName) {
        throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกชื่อผู้ใช้และชื่อ-นามสกุลครู');
      }
      if (input.initialPassword.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
        throw new ApiError(
          'VALIDATION_ERROR',
          `รหัสผ่านต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
        );
      }
      if (accounts.has(username)) {
        throw new ApiError('CONFLICT', `ชื่อผู้ใช้ "${username}" มีอยู่ในระบบแล้ว`);
      }
      const timestamp = nowIso();
      const record = {
        id: nextId('teacher'),
        username,
        password: input.initialPassword,
        fullName,
        role: 'teacher' as const,
        active: true,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      accounts.set(username, record);
      return toTeacherSummary(record);
    },

    async updateTeacher(input) {
      requireAdmin(input.token);
      const target = findAccountById(input.teacherId);
      if (!target || target.role !== 'teacher') {
        throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครูที่ต้องการแก้ไข');
      }
      target.fullName = input.fullName.trim();
      target.active = input.status !== 'disabled';
      target.updatedAt = nowIso();
      if (!target.active) {
        for (const [token, session] of sessions.entries()) {
          if (session.username === target.username) {
            sessions.delete(token);
          }
        }
      }
      return toTeacherSummary(target);
    },

    async resetTeacherPassword(input) {
      requireAdmin(input.token);
      if (input.newPassword.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
        throw new ApiError(
          'VALIDATION_ERROR',
          `รหัสผ่านต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
        );
      }
      const target = findAccountById(input.teacherId);
      if (!target || target.role !== 'teacher') {
        throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครู');
      }
      target.password = input.newPassword;
      target.updatedAt = nowIso();
    },

    async bulkImportTeachers(input) {
      requireAdmin(input.token);
      const seen = new Set<string>();
      const prepared = input.rows.map((row) => {
        const username = row.username.trim();
        const fullName = row.fullName.trim();
        if (!username || !fullName || row.password.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
          throw new ApiError('VALIDATION_ERROR', 'ข้อมูลนำเข้าครูไม่ถูกต้อง');
        }
        if (accounts.has(username) || seen.has(username)) {
          throw new ApiError('CONFLICT', `ชื่อผู้ใช้ "${username}" ซ้ำในระบบหรือในไฟล์`);
        }
        seen.add(username);
        return {
          id: nextId('teacher'),
          username,
          password: row.password,
          fullName,
          role: 'teacher' as const,
          active: row.status !== 'disabled',
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
      });
      for (const rec of prepared) {
        accounts.set(rec.username, rec);
      }
      return { importedCount: prepared.length };
    },

    async listTerms(token) {
      const account = requireAccountByToken(token);
      return terms.map((term) => ({
        ...term,
        periodControls:
          account.role === 'teacher'
            ? term.periodControls
                .filter((p) => p.status !== 'hidden')
                .map((p) => ({
                  ...p,
                  status: term.isActive ? p.status : 'locked',
                }))
            : term.periodControls.map((p) => ({ ...p })),
      }));
    },

    async createTerm(input) {
      requireAdmin(input.token);
      const academicYear = input.academicYear.trim();
      const termNumber = input.termNumber.trim();
      const displayLabel = input.displayLabel.trim() || `${termNumber}/${academicYear}`;
      if (!academicYear || !termNumber) {
        throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกปีการศึกษาและภาคเรียน');
      }
      if (terms.some((t) => t.academicYear === academicYear && t.termNumber === termNumber)) {
        throw new ApiError('CONFLICT', `ภาคเรียน ${displayLabel} มีอยู่ในระบบแล้ว`);
      }
      const timestamp = nowIso();
      if (input.activate) {
        for (const t of terms) {
          t.isActive = false;
        }
      }
      const created: AcademicTerm = {
        id: nextId('term'),
        academicYear,
        termNumber,
        displayLabel,
        isActive: Boolean(input.activate),
        createdAt: timestamp,
        periodControls: GRADING_PERIOD_ORDER.map((periodKey) => ({
          periodKey,
          status: 'hidden',
          updatedAt: timestamp,
        })),
      };
      terms.push(created);
      return structuredClone(created);
    },

    async setActiveTerm(input) {
      requireAdmin(input.token);
      const target = terms.find((t) => t.id === input.termId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
      }
      for (const t of terms) {
        t.isActive = t.id === input.termId;
      }
      return structuredClone(target);
    },

    async setGradingPeriodStatus(input) {
      requireAdmin(input.token);
      const target = terms.find((t) => t.id === input.termId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
      }
      const control = target.periodControls.find(
        (p) => p.periodKey === input.periodKey,
      );
      if (control) {
        control.status = input.status;
        control.updatedAt = nowIso();
      }
      for (const a of assignments) {
        if (a.termId === input.termId) {
          delete a.overrideUnlocks[input.periodKey];
        }
      }
      return structuredClone(target);
    },

    async listStudents(input) {
      requireAdmin(input.token);
      return students
        .filter(
          (s) =>
            s.termId === input.termId &&
            (!input.gradeLevel || s.gradeLevel === input.gradeLevel) &&
            (!input.room || s.room === input.room),
        )
        .map((s) => ({ ...s }))
        .sort(
          (a, b) =>
            a.gradeLevel.localeCompare(b.gradeLevel, 'th') ||
            a.room.localeCompare(b.room, 'th', { numeric: true }) ||
            a.seatNumber - b.seatNumber,
        );
    },

    async listAvailableRooms(token, termId) {
      requireAccountByToken(token);
      const map = new Map<string, RoomOption>();
      for (const s of students) {
        if (s.termId !== termId) {
          continue;
        }
        const key = `${s.gradeLevel}::${s.room}`;
        const entry = map.get(key) ?? {
          gradeLevel: s.gradeLevel,
          room: s.room,
          activeStudentCount: 0,
        };
        if (s.status === 'active') {
          entry.activeStudentCount += 1;
        }
        map.set(key, entry);
      }
      return [...map.values()].sort(
        (a, b) =>
          a.gradeLevel.localeCompare(b.gradeLevel, 'th') ||
          a.room.localeCompare(b.room, 'th', { numeric: true }),
      );
    },

    async upsertStudent(input) {
      requireAdmin(input.token);
      const studentCode = input.studentCode.trim();
      const fullName = input.fullName.trim();
      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();
      if (!studentCode || !fullName || !gradeLevel || !room) {
        throw new ApiError('VALIDATION_ERROR', 'ข้อมูลนักเรียนไม่ครบถ้วน');
      }
      const dup = students.some(
        (s) =>
          s.termId === input.termId &&
          s.studentCode === studentCode &&
          s.id !== input.studentId,
      );
      if (dup) {
        throw new ApiError('CONFLICT', `รหัสนักเรียน "${studentCode}" ซ้ำในภาคเรียนนี้`);
      }

      if (input.studentId) {
        const target = students.find((s) => s.id === input.studentId);
        if (!target) {
          throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลนักเรียน');
        }
        target.studentCode = studentCode;
        target.fullName = fullName;
        target.gradeLevel = gradeLevel;
        target.room = room;
        target.seatNumber = input.seatNumber;
        target.status = input.status;
        return { ...target };
      }

      const created: StudentRecord = {
        id: nextId('student'),
        termId: input.termId,
        studentCode,
        fullName,
        gradeLevel,
        room,
        seatNumber: input.seatNumber,
        status: input.status,
      };
      students.push(created);
      return { ...created };
    },

    async bulkImportStudents(input) {
      requireAdmin(input.token);
      const existing = new Set(
        students
          .filter((s) => s.termId === input.termId)
          .map((s) => s.studentCode),
      );
      const seen = new Set<string>();
      const prepared: StudentRecord[] = input.rows.map((row) => {
        const studentCode = row.studentCode.trim();
        const fullName = row.fullName.trim();
        const gradeLevel = row.gradeLevel.trim();
        const room = row.room.trim();
        if (!studentCode || !fullName || !gradeLevel || !room) {
          throw new ApiError('VALIDATION_ERROR', 'ข้อมูลนักเรียนในไฟล์ไม่ครบถ้วน');
        }
        if (existing.has(studentCode) || seen.has(studentCode)) {
          throw new ApiError('CONFLICT', `รหัสนักเรียน "${studentCode}" ซ้ำ`);
        }
        seen.add(studentCode);
        return {
          id: nextId('student'),
          termId: input.termId,
          studentCode,
          fullName,
          gradeLevel,
          room,
          seatNumber: row.seatNumber,
          status: row.status === 'withdrawn' ? 'withdrawn' : 'active',
        };
      });
      students.push(...prepared);
      return { importedCount: prepared.length };
    },

    async listTeachingAssignments(token, termId) {
      const account = requireAccountByToken(token);
      return assignments
        .filter(
          (a) =>
            a.termId === termId &&
            (account.role === 'admin' || a.teacherId === account.id),
        )
        .map(toAssignmentSummary);
    },

    async createTeachingAssignment(input) {
      const account = requireAccountByToken(input.token);
      if (account.role !== 'teacher') {
        throw new ApiError('FORBIDDEN', 'เฉพาะครูเท่านั้นที่สร้างรายวิชาที่สอนได้');
      }
      const term = terms.find((t) => t.id === input.termId);
      if (!term || !term.isActive) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'สามารถสร้างรายวิชาที่สอนได้เฉพาะในภาคเรียนปัจจุบันเท่านั้น',
        );
      }
      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();
      const subjectCode = input.subjectCode.trim();
      const subjectName = input.subjectName.trim();
      if (!gradeLevel || !room || !subjectCode || !subjectName) {
        throw new ApiError('VALIDATION_ERROR', 'ข้อมูลรายวิชาที่สอนไม่ครบถ้วน');
      }
      validateMaxSum(input.maxScores);
      const timestamp = nowIso();
      const created: StoredAssignment = {
        id: nextId('assign'),
        termId: input.termId,
        teacherId: account.id,
        teacherName: account.fullName,
        gradeLevel,
        room,
        subjectCode,
        subjectName,
        maxScores: { ...input.maxScores },
        overrideUnlocks: {},
        submissionStatuses: {
          pre_midterm: 'not_started',
          midterm: 'not_started',
          post_midterm: 'not_started',
          final: 'not_started',
        },
        submittedAtByPeriod: {},
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      assignments.push(created);
      return toAssignmentSummary(created);
    },

    async updateTeachingAssignment(input) {
      const account = requireAccountByToken(input.token);
      const target = assignments.find((a) => a.id === input.assignmentId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
      }
      if (account.role !== 'teacher' || target.teacherId !== account.id) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์แก้ไขรายวิชาที่สอนนี้');
      }
      const term = terms.find((t) => t.id === target.termId);
      if (!term || !term.isActive) {
        throw new ApiError('VALIDATION_ERROR', 'ไม่สามารถแก้ไขรายวิชาในภาคเรียนเก่าได้');
      }
      validateMaxSum(input.maxScores);

      const visible = computeVisiblePeriods(term, target);
      for (const periodKey of GRADING_PERIOD_ORDER) {
        if (input.maxScores[periodKey] === target.maxScores[periodKey]) {
          continue;
        }
        const vp = visible.find((p) => p.periodKey === periodKey);
        if (vp?.status === 'locked') {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ไม่สามารถแก้ไขคะแนนเต็มของช่วง ${GRADING_PERIOD_LABELS[periodKey]} ได้เนื่องจากปิดรับแล้ว`,
          );
        }
        for (const s of students.filter(
          (st) =>
            st.termId === target.termId &&
            st.gradeLevel === target.gradeLevel &&
            st.room === target.room,
        )) {
          const val = scoreMap.get(scoreKey(target.id, s.id))?.[periodKey];
          if (val !== null && val !== undefined && val > input.maxScores[periodKey]) {
            throw new ApiError(
              'VALIDATION_ERROR',
              `ไม่สามารถลดคะแนนเต็มต่ำกว่าคะแนนที่กรอกไปแล้ว (${val})`,
            );
          }
        }
      }

      target.subjectCode = input.subjectCode.trim();
      target.subjectName = input.subjectName.trim();
      target.maxScores = { ...input.maxScores };
      target.updatedAt = nowIso();
      return toAssignmentSummary(target);
    },

    async getTeachingAssignmentDetail(token, assignmentId) {
      const account = requireAccountByToken(token);
      const target = assignments.find((a) => a.id === assignmentId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
      }
      if (account.role !== 'admin' && target.teacherId !== account.id) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์เข้าถึงรายวิชาที่สอนนี้');
      }
      const term = terms.find((t) => t.id === target.termId)!;
      const summary = toAssignmentSummary(target);
      const visibleKeys = new Set<GradingPeriodKey>(
        summary.visiblePeriods.map((p) => p.periodKey),
      );
      const activeStudents = students
        .filter(
          (s) =>
            s.termId === target.termId &&
            s.gradeLevel === target.gradeLevel &&
            s.room === target.room &&
            s.status === 'active',
        )
        .sort(
          (a, b) =>
            a.seatNumber - b.seatNumber ||
            a.studentCode.localeCompare(b.studentCode, 'en', { numeric: true }),
        );

      const studentRows: StudentScoreRow[] = activeStudents.map((s) => {
        const stored = scoreMap.get(scoreKey(target.id, s.id));
        const scores: Partial<ScoreValuesByPeriod> = {};
        for (const key of GRADING_PERIOD_ORDER) {
          if (account.role === 'teacher' && !visibleKeys.has(key)) {
            continue;
          }
          scores[key] = stored?.[key] ?? null;
        }
        return {
          studentId: s.id,
          studentCode: s.studentCode,
          fullName: s.fullName,
          seatNumber: s.seatNumber,
          scores,
        };
      });

      return {
        assignment: summary,
        term: {
          ...term,
          periodControls:
            account.role === 'teacher'
              ? term.periodControls
                  .filter((p) => p.status !== 'hidden')
                  .map((p) => ({
                    ...p,
                    status: term.isActive ? p.status : 'locked',
                  }))
              : term.periodControls.map((p) => ({ ...p })),
        },
        students: studentRows,
      };
    },

    async saveScoreBatch(input) {
      const account = requireAccountByToken(input.token);
      const target = assignments.find((a) => a.id === input.assignmentId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
      }
      if (account.role !== 'teacher' || target.teacherId !== account.id) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์บันทึกคะแนนในรายวิชานี้');
      }
      const term = terms.find((t) => t.id === target.termId);
      if (!term || !term.isActive) {
        throw new ApiError('VALIDATION_ERROR', 'ไม่สามารถแก้ไขคะแนนในภาคเรียนเก่าได้');
      }
      const visible = computeVisiblePeriods(term, target);
      const openKeys = new Set(
        visible.filter((p) => p.status === 'open').map((p) => p.periodKey),
      );
      const activeStudentIds = new Set(
        students
          .filter(
            (s) =>
              s.termId === target.termId &&
              s.gradeLevel === target.gradeLevel &&
              s.room === target.room &&
              s.status === 'active',
          )
          .map((s) => s.id),
      );

      const touched = new Set<GradingPeriodKey>();
      for (const upd of input.updates) {
        if (!openKeys.has(upd.periodKey)) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ช่วงคะแนน ${GRADING_PERIOD_LABELS[upd.periodKey]} ไม่ได้เปิดให้กรอกคะแนน`,
          );
        }
        if (!activeStudentIds.has(upd.studentId)) {
          throw new ApiError('VALIDATION_ERROR', 'ไม่พบนักเรียนในห้องเรียนปัจจุบัน');
        }
        if (
          upd.value !== null &&
          (!Number.isFinite(upd.value) ||
            upd.value < 0 ||
            upd.value > target.maxScores[upd.periodKey])
        ) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `คะแนนช่วง ${GRADING_PERIOD_LABELS[upd.periodKey]} เกินขอบเขตที่กำหนด`,
          );
        }
        touched.add(upd.periodKey);
        const key = scoreKey(target.id, upd.studentId);
        const existing: ScoreValuesByPeriod = scoreMap.get(key) ?? {
          pre_midterm: null,
          midterm: null,
          post_midterm: null,
          final: null,
        };
        existing[upd.periodKey] = upd.value;
        scoreMap.set(key, existing);
      }

      for (const periodKey of touched) {
        const hasAny = [...activeStudentIds].some((sid) => {
          const v = scoreMap.get(scoreKey(target.id, sid))?.[periodKey];
          return v !== null && v !== undefined;
        });
        target.submissionStatuses[periodKey] = hasAny ? 'draft' : 'not_started';
        delete target.submittedAtByPeriod[periodKey];
      }
      target.updatedAt = nowIso();
      return this.getTeachingAssignmentDetail(input.token, input.assignmentId);
    },

    async submitGradingPeriod(input) {
      const account = requireAccountByToken(input.token);
      const target = assignments.find((a) => a.id === input.assignmentId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
      }
      if (account.role !== 'teacher' || target.teacherId !== account.id) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์ยืนยันส่งคะแนนในรายวิชานี้');
      }
      const term = terms.find((t) => t.id === target.termId);
      if (!term || !term.isActive) {
        throw new ApiError('VALIDATION_ERROR', 'ไม่สามารถยืนยันส่งคะแนนในภาคเรียนเก่าได้');
      }
      const visible = computeVisiblePeriods(term, target);
      const period = visible.find((p) => p.periodKey === input.periodKey);
      if (!period || period.status !== 'open') {
        throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนนี้ไม่ได้เปิดให้ส่งคะแนน');
      }
      const activeStudents = students.filter(
        (s) =>
          s.termId === target.termId &&
          s.gradeLevel === target.gradeLevel &&
          s.room === target.room &&
          s.status === 'active',
      );
      if (activeStudents.length === 0) {
        throw new ApiError('VALIDATION_ERROR', 'ไม่พบนักเรียนในห้องเรียนนี้');
      }
      const missing = activeStudents.filter((s) => {
        const v = scoreMap.get(scoreKey(target.id, s.id))?.[input.periodKey];
        return v === null || v === undefined;
      });
      if (missing.length > 0) {
        throw new ApiError(
          'VALIDATION_ERROR',
          `ยังกรอกคะแนนไม่ครบทุกคน (เหลือ ${missing.length} คน)`,
        );
      }
      target.submissionStatuses[input.periodKey] = 'submitted';
      target.submittedAtByPeriod[input.periodKey] = nowIso();
      target.updatedAt = nowIso();
      return this.getTeachingAssignmentDetail(input.token, input.assignmentId);
    },

    async getAdminDashboard(token, termId): Promise<AdminDashboardData> {
      requireAdmin(token);
      const term = terms.find((t) => t.id === termId);
      if (!term) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
      }
      const items: AdminAssignmentRow[] = assignments
        .filter((a) => a.termId === termId)
        .map((a) => {
          const activeStudents = students.filter(
            (s) =>
              s.termId === termId &&
              s.gradeLevel === a.gradeLevel &&
              s.room === a.room &&
              s.status === 'active',
          );
          const completionByPeriod = {} as Record<
            GradingPeriodKey,
            PeriodCompletionCount
          >;
          for (const pk of GRADING_PERIOD_ORDER) {
            const enteredCount = activeStudents.filter((s) => {
              const v = scoreMap.get(scoreKey(a.id, s.id))?.[pk];
              return v !== null && v !== undefined;
            }).length;
            completionByPeriod[pk] = {
              enteredCount,
              totalActiveCount: activeStudents.length,
            };
          }
          return {
            assignment: toAssignmentSummary(a),
            completionByPeriod,
          };
        });

      return {
        term: structuredClone(term),
        items,
      };
    },

    async setPeriodOverrideUnlock(input) {
      requireAdmin(input.token);
      const target = assignments.find((a) => a.id === input.assignmentId);
      if (!target) {
        throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
      }
      const term = terms.find((t) => t.id === target.termId);
      if (!term || !term.isActive) {
        throw new ApiError('VALIDATION_ERROR', 'ไม่สามารถปลดล็อกในภาคเรียนเก่าได้');
      }
      if (input.unlocked) {
        target.overrideUnlocks[input.periodKey] = true;
      } else {
        delete target.overrideUnlocks[input.periodKey];
      }
      target.updatedAt = nowIso();
      return toAssignmentSummary(target);
    },

    async getConsolidatedExportData(input): Promise<ConsolidatedExportData> {
      requireAdmin(input.token);
      const term = terms.find((t) => t.id === input.termId);
      if (!term) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
      }
      const matching = assignments.filter(
        (a) =>
          a.termId === input.termId &&
          a.gradeLevel === input.gradeLevel.trim() &&
          a.room === input.room.trim(),
      );
      const details = await Promise.all(
        matching.map((a) => this.getTeachingAssignmentDetail(input.token, a.id)),
      );
      return {
        term: structuredClone(term),
        gradeLevel: input.gradeLevel.trim(),
        room: input.room.trim(),
        assignments: details,
      };
    },

    async getRoomScoreReport(input): Promise<RoomScoreReportData> {
      const account = requireAccountByToken(input.token);
      const term = terms.find((t) => t.id === input.termId);
      if (!term) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
      }
      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();
      if (!gradeLevel || !room) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'กรุณาเลือกระดับชั้นและห้องเรียนที่ต้องการออกรายงาน',
        );
      }

      const visiblePeriodKeys: GradingPeriodKey[] = GRADING_PERIOD_ORDER.filter(
        (key) => {
          const status =
            term.periodControls.find((p) => p.periodKey === key)?.status ??
            'hidden';
          return status !== 'hidden';
        },
      );

      const activeStudents: RoomScoreReportStudent[] = students
        .filter(
          (s) =>
            s.termId === input.termId &&
            s.gradeLevel === gradeLevel &&
            s.room === room &&
            s.status === 'active',
        )
        .sort(
          (a, b) =>
            a.seatNumber - b.seatNumber ||
            a.studentCode.localeCompare(b.studentCode, 'en', { numeric: true }),
        )
        .map((s) => ({
          studentId: s.id,
          studentCode: s.studentCode,
          fullName: s.fullName,
          seatNumber: s.seatNumber,
        }));

      const matchingAssignments = assignments
        .filter(
          (a) =>
            a.termId === input.termId &&
            a.gradeLevel === gradeLevel &&
            a.room === room,
        )
        .sort(
          (a, b) =>
            a.subjectCode.localeCompare(b.subjectCode, 'th', { numeric: true }) ||
            a.subjectName.localeCompare(b.subjectName, 'th'),
        );

      const reportAssignments: RoomScoreReportAssignment[] =
        matchingAssignments.map((a) => {
          const scoresByStudentId: Record<
            string,
            Partial<ScoreValuesByPeriod>
          > = {};
          for (const st of activeStudents) {
            const stored = scoreMap.get(scoreKey(a.id, st.studentId));
            const scores: Partial<ScoreValuesByPeriod> = {};
            for (const key of visiblePeriodKeys) {
              scores[key] = stored?.[key] ?? null;
            }
            scoresByStudentId[st.studentId] = scores;
          }
          return {
            assignmentId: a.id,
            subjectCode: a.subjectCode,
            subjectName: a.subjectName,
            teacherName: a.teacherName,
            maxScores: { ...a.maxScores },
            submissionStatuses: { ...a.submissionStatuses },
            scoresByStudentId,
          };
        });

      return {
        term: {
          ...term,
          periodControls:
            account.role === 'teacher'
              ? term.periodControls
                  .filter((p) => p.status !== 'hidden')
                  .map((p) => ({
                    ...p,
                    status: term.isActive ? p.status : 'locked',
                  }))
              : term.periodControls.map((p) => ({ ...p })),
        },
        gradeLevel,
        room,
        visiblePeriodKeys,
        students: activeStudents,
        assignments: reportAssignments,
      };
    },

    async getSchoolProfile() {
      return { ...schoolProfile };
    },

    async updateSchoolProfile(input) {
      requireAdmin(input.token);
      const logoDataUrl = validateSchoolLogoDataUrl(input.logoDataUrl);
      schoolProfile = {
        schoolName: input.schoolName.trim(),
        logoDataUrl,
        directorName: (input.directorName ?? '').trim(),
        directorTitle:
          (input.directorTitle ?? '').trim() || DEFAULT_DIRECTOR_TITLE,
      };
      return { ...schoolProfile };
    },

    async getSignatureDirectory(token): Promise<SignatureDirectory> {
      requireAccountByToken(token);
      const teachers: TeacherSignatureEntry[] = [...accounts.values()]
        .filter((acc) => acc.role === 'teacher')
        .map((acc) => ({
          teacherId: acc.id,
          fullName: acc.fullName,
          status: (acc.active ? 'active' : 'disabled') as 'active' | 'disabled',
          signatureDataUrl: teacherSignatures.get(acc.id) ?? null,
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'));

      return {
        directorSignatureDataUrl,
        teachers,
      };
    },

    async updateMySignature(input) {
      const account = requireAccountByToken(input.token);
      const signatureDataUrl = validateSignatureDataUrl(input.signatureDataUrl);
      teacherSignatures.set(account.id, signatureDataUrl);
      return { signatureDataUrl };
    },

    async updateTeacherSignature(input) {
      requireAdmin(input.token);
      const target = findAccountById(input.teacherId);
      if (!target || target.role !== 'teacher') {
        throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครูที่ต้องการแก้ไขลายเซ็น');
      }
      const signatureDataUrl = validateSignatureDataUrl(input.signatureDataUrl);
      teacherSignatures.set(target.id, signatureDataUrl);
      return {
        teacherId: target.id,
        fullName: target.fullName,
        status: target.active ? 'active' : 'disabled',
        signatureDataUrl,
      };
    },

    async updateDirectorSignature(input) {
      requireAdmin(input.token);
      directorSignatureDataUrl = validateSignatureDataUrl(
        input.signatureDataUrl,
      );
      return { directorSignatureDataUrl };
    },
  };
}
