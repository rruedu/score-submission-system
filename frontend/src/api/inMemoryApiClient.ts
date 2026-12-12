import {
  AUTH_LIMITS,
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type ApiClient,
  type AuthenticatedAccount,
  type RoomOption,
  type StudentRecord,
  type TeacherAccountSummary,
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
  let idCounter = 0;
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
      requireAdmin(tokenOrThrow(input.token));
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
  };
}

function tokenOrThrow(token: string): string {
  return token;
}
