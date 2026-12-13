import {
  ApiError,
  STUDENT_AUTH_LIMITS,
  type AuthenticatedStudent,
  type StudentChangePasswordInput,
  type StudentLoginInput,
  type StudentLoginResult,
  type StudentSessionScope,
} from '@shared/index.js';
import { hashPassword, type ServiceContext } from './context.js';
import type { SheetRow } from './sheetStore.js';
import {
  computeCredentialVersion,
  parseAndVerifyStudentToken,
  signStudentToken,
  timingSafeEqualStrings,
} from './studentToken.js';

const LOCKOUT_CACHE_PREFIX = 'student_login_fail:';

interface LockoutEntry {
  count: number;
  lockedUntilMs?: number;
}

function isInitialOrResetAccount(accountRow: SheetRow | undefined): boolean {
  if (!accountRow) {
    return true;
  }
  if (accountRow.must_change_password === 'true') {
    return true;
  }
  return !(accountRow.password_hash ?? '').trim();
}

function verifyStoredPassword(
  ctx: ServiceContext,
  accountRow: SheetRow | undefined,
  password: string,
): boolean {
  const expectedHash = hashPassword(
    ctx.crypto,
    accountRow?.salt ?? '',
    password,
  );
  return timingSafeEqualStrings(expectedHash, accountRow?.password_hash ?? '');
}

function resolveActiveStudentInCurrentTerm(
  ctx: ServiceContext,
  studentCode: string,
): { activeTerm: SheetRow; studentRow: SheetRow } {
  const activeTerm = ctx.store
    .getRows('Terms')
    .find((row) => row.is_active === 'true');
  if (!activeTerm) {
    throw new ApiError(
      'ACCOUNT_DISABLED',
      'ยังไม่มีภาคเรียนปัจจุบันที่เปิดใช้งาน กรุณาติดต่อฝ่ายวิชาการ',
    );
  }

  const allMatching = ctx.store
    .getRows('Students')
    .filter((row) => (row.student_code ?? '').trim() === studentCode);

  const inActiveTerm = allMatching.find(
    (row) => row.term_id === activeTerm.term_id,
  );
  if (inActiveTerm) {
    if (inActiveTerm.status !== 'active') {
      throw new ApiError(
        'ACCOUNT_DISABLED',
        'นักเรียนมีสถานะพ้นสภาพหรือลาออกในภาคเรียนปัจจุบัน ไม่สามารถเข้าสู่ระบบได้',
      );
    }
    return { activeTerm, studentRow: inActiveTerm };
  }

  if (allMatching.length > 0) {
    throw new ApiError(
      'ACCOUNT_DISABLED',
      'ไม่พบข้อมูลนักเรียนที่กำลังศึกษาในภาคเรียนปัจจุบัน ไม่สามารถเข้าสู่ระบบได้',
    );
  }

  throw new ApiError('INVALID_CREDENTIALS', 'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง');
}

function findStudentAccountRow(
  ctx: ServiceContext,
  studentCode: string,
): SheetRow | undefined {
  return ctx.store
    .getRowsOrEmpty('StudentAccounts')
    .find((row) => (row.student_code ?? '').trim() === studentCode);
}

function toAuthenticatedStudent(
  studentRow: SheetRow,
  activeTerm: SheetRow,
  scope: StudentSessionScope,
): AuthenticatedStudent {
  const parsedSeat = Number(studentRow.seat_number ?? '0');
  return {
    studentCode: (studentRow.student_code ?? '').trim(),
    fullName: studentRow.full_name ?? '',
    gradeLevel: studentRow.grade_level ?? '',
    room: studentRow.room ?? '',
    seatNumber: Number.isFinite(parsedSeat) ? parsedSeat : 0,
    termId: activeTerm.term_id ?? '',
    termDisplayLabel: activeTerm.display_label ?? '',
    scope,
  };
}

function lockoutCacheKey(studentCode: string): string {
  return `${LOCKOUT_CACHE_PREFIX}${studentCode}`;
}

function readLockoutEntry(
  ctx: ServiceContext,
  studentCode: string,
): LockoutEntry | null {
  const raw = ctx.cache.get(lockoutCacheKey(studentCode));
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LockoutEntry>;
    if (typeof parsed.count !== 'number' || !Number.isFinite(parsed.count)) {
      return null;
    }
    return {
      count: parsed.count,
      lockedUntilMs:
        typeof parsed.lockedUntilMs === 'number' &&
        Number.isFinite(parsed.lockedUntilMs)
          ? parsed.lockedUntilMs
          : undefined,
    };
  } catch {
    return null;
  }
}

function clearStudentLoginLockout(
  ctx: ServiceContext,
  studentCode: string,
): void {
  ctx.cache.remove(lockoutCacheKey(studentCode));
}

function recordFailedLoginAttempt(
  ctx: ServiceContext,
  studentCode: string,
  previousCount: number,
  nowMs: number,
): never {
  const nextCount = previousCount + 1;
  if (nextCount >= STUDENT_AUTH_LIMITS.MAX_FAILED_ATTEMPTS) {
    const lockedUntilMs =
      nowMs + STUDENT_AUTH_LIMITS.LOCKOUT_DURATION_SECONDS * 1000;
    ctx.cache.put(
      lockoutCacheKey(studentCode),
      JSON.stringify({ count: nextCount, lockedUntilMs }),
      STUDENT_AUTH_LIMITS.LOCKOUT_DURATION_SECONDS,
    );
    throw new ApiError(
      'RATE_LIMITED',
      'กรอกรหัสผ่านผิดครบ 5 ครั้ง บัญชีถูกล็อกชั่วคราว 15 นาที กรุณารอสักครู่แล้วลองใหม่',
    );
  }
  ctx.cache.put(
    lockoutCacheKey(studentCode),
    JSON.stringify({ count: nextCount }),
    STUDENT_AUTH_LIMITS.LOCKOUT_DURATION_SECONDS,
  );
  throw new ApiError('INVALID_CREDENTIALS', 'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง');
}

function verifyStudentSession(
  ctx: ServiceContext,
  token: string,
): {
  student: AuthenticatedStudent;
  accountRow: SheetRow | undefined;
  activeTerm: SheetRow;
  studentRow: SheetRow;
} {
  const claims = parseAndVerifyStudentToken(ctx, token);
  const { activeTerm, studentRow } = resolveActiveStudentInCurrentTerm(
    ctx,
    claims.sub,
  );
  const accountRow = findStudentAccountRow(ctx, claims.sub);
  const expectedCv = computeCredentialVersion(ctx.crypto, accountRow);
  if (!timingSafeEqualStrings(claims.cv, expectedCv)) {
    throw new ApiError(
      'UNAUTHORIZED',
      'เซสชันนักเรียนถูกยกเลิกเนื่องจากมีการเปลี่ยนรหัสผ่าน กรุณาเข้าสู่ระบบใหม่',
    );
  }
  if (claims.scope === 'active' && isInitialOrResetAccount(accountRow)) {
    throw new ApiError(
      'UNAUTHORIZED',
      'กรุณาเข้าสู่ระบบและตั้งรหัสผ่านใหม่ก่อนใช้งาน',
    );
  }
  return {
    student: toAuthenticatedStudent(studentRow, activeTerm, claims.scope),
    accountRow,
    activeTerm,
    studentRow,
  };
}

export function requireActiveStudentSession(
  ctx: ServiceContext,
  token: string,
): AuthenticatedStudent {
  const { student } = verifyStudentSession(ctx, token);
  if (student.scope !== 'active') {
    throw new ApiError(
      'FORBIDDEN',
      'กรุณาเปลี่ยนรหัสผ่านใหม่ก่อนเข้าใช้งานพอร์ทัลนักเรียน',
    );
  }
  return student;
}

function validateStudentNewPassword(
  studentCode: string,
  newPassword: string,
): void {
  if (newPassword === studentCode || newPassword.trim() === studentCode) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสนักเรียน',
    );
  }
  if (newPassword.length < STUDENT_AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
    throw new ApiError(
      'VALIDATION_ERROR',
      `รหัสผ่านใหม่ต้องมีอย่างน้อย ${STUDENT_AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
    );
  }
}

export function createStudentAuthService(ctx: ServiceContext) {
  return {
    studentLogin(input: StudentLoginInput): StudentLoginResult {
      const studentCode = input.studentCode.trim();
      const password = input.password;
      if (!studentCode || !password) {
        throw new ApiError(
          'INVALID_CREDENTIALS',
          'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง',
        );
      }

      const nowMs = ctx.clock.now().getTime();
      const lockout = readLockoutEntry(ctx, studentCode);
      if (lockout?.lockedUntilMs && nowMs < lockout.lockedUntilMs) {
        throw new ApiError(
          'RATE_LIMITED',
          'กรอกรหัสผ่านผิดเกินกำหนด บัญชีถูกล็อกชั่วคราว 15 นาที กรุณาลองใหม่ภายหลัง',
        );
      }

      const { activeTerm, studentRow } = resolveActiveStudentInCurrentTerm(
        ctx,
        studentCode,
      );
      const accountRow = findStudentAccountRow(ctx, studentCode);
      const isInitial = isInitialOrResetAccount(accountRow);

      const passwordValid = isInitial
        ? password === studentCode
        : verifyStoredPassword(ctx, accountRow, password);

      if (!passwordValid) {
        recordFailedLoginAttempt(
          ctx,
          studentCode,
          lockout?.lockedUntilMs ? 0 : (lockout?.count ?? 0),
          nowMs,
        );
      }

      clearStudentLoginLockout(ctx, studentCode);
      const scope: StudentSessionScope = isInitial
        ? 'must_change_password'
        : 'active';
      const { token, expiresAt } = signStudentToken(
        ctx,
        studentCode,
        scope,
        accountRow,
        nowMs,
      );

      return {
        token,
        expiresAt,
        student: toAuthenticatedStudent(studentRow, activeTerm, scope),
      };
    },

    studentGetSession(token: string): AuthenticatedStudent {
      return requireActiveStudentSession(ctx, token);
    },

    studentChangePassword(
      input: StudentChangePasswordInput,
    ): StudentLoginResult {
      // Reject malformed/expired/non-student tokens before acquiring ScriptLock.
      parseAndVerifyStudentToken(ctx, input.token);
      return ctx.store.withLock(() => {
        const { student, accountRow, activeTerm, studentRow } =
          verifyStudentSession(ctx, input.token);
        const studentCode = student.studentCode;

        if (student.scope === 'active') {
          if (
            !input.currentPassword ||
            !verifyStoredPassword(ctx, accountRow, input.currentPassword)
          ) {
            throw new ApiError(
              'INVALID_CREDENTIALS',
              'รหัสผ่านปัจจุบันไม่ถูกต้อง',
            );
          }
        }

        validateStudentNewPassword(studentCode, input.newPassword);

        const nowMs = ctx.clock.now().getTime();
        const nowIso = new Date(nowMs).toISOString();
        const nextSalt = ctx.crypto.randomHex(16);
        const nextHash = hashPassword(ctx.crypto, nextSalt, input.newPassword);
        const nextAccountRow: SheetRow = {
          student_code: studentCode,
          salt: nextSalt,
          password_hash: nextHash,
          must_change_password: 'false',
          password_updated_at: nowIso,
          updated_at: nowIso,
          updated_by: studentCode,
        };

        ctx.store.upsertRows('StudentAccounts', ['student_code'], [
          nextAccountRow,
        ]);
        clearStudentLoginLockout(ctx, studentCode);

        const { token, expiresAt } = signStudentToken(
          ctx,
          studentCode,
          'active',
          nextAccountRow,
          nowMs,
        );
        return {
          token,
          expiresAt,
          student: toAuthenticatedStudent(studentRow, activeTerm, 'active'),
        };
      });
    },
  };
}
