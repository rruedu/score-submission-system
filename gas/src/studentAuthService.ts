import {
  ApiError,
  STUDENT_AUTH_LIMITS,
  type AuthenticatedStudent,
  type ResetStudentPasswordInput,
  type StudentAccountListData,
  type StudentAccountOverview,
  type StudentChangePasswordInput,
  type StudentLoginInput,
  type StudentLoginResult,
  type StudentPortalProfile,
  type StudentSessionScope,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import {
  clearLoginLockout,
  runWithLoginLockout,
} from './loginLockout.js';
import {
  mintPasswordCredential,
  timingSafeEqualStrings,
  verifyPasswordCredential,
} from './passwordCredentials.js';
import type { SheetRow } from './sheetStore.js';
import {
  readStudentAccountByCode,
  readStudentEnrollmentsByCode,
  readStudentTerms,
  type StudentAccountCredential,
  type StudentPortalEnrollment,
  type StudentPortalTermEntry,
} from './studentPortalCache.js';
import {
  computeCredentialVersion,
  parseAndVerifyStudentToken,
  signStudentToken,
} from './studentToken.js';
import { sortStudents, toStudentRecord } from './termSnapshot.js';

const STUDENT_LOCKOUT_POLICY = {
  maxFailedAttempts: STUDENT_AUTH_LIMITS.MAX_FAILED_ATTEMPTS,
  lockoutDurationSeconds: STUDENT_AUTH_LIMITS.LOCKOUT_DURATION_SECONDS,
  invalidCredentialsMessage: 'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง',
} as const;

export interface VerifiedStudentSession {
  student: AuthenticatedStudent;
  terms: readonly StudentPortalTermEntry[];
  enrollments: readonly StudentPortalEnrollment[];
  activeTerm: StudentPortalTermEntry;
  activeEnrollment: StudentPortalEnrollment;
  account: StudentAccountCredential | undefined;
}

function isInitialOrResetAccount(
  account: StudentAccountCredential | undefined,
): boolean {
  if (!account) {
    return true;
  }
  if (account.mustChangePassword) {
    return true;
  }
  return !account.passwordHash.trim();
}

function resolveActiveStudentContext(
  ctx: ServiceContext,
  studentCode: string,
  authoritative = false,
): {
  terms: StudentPortalTermEntry[];
  activeTerm: StudentPortalTermEntry;
  enrollments: StudentPortalEnrollment[];
  activeEnrollment: StudentPortalEnrollment;
} {
  const terms = readStudentTerms(ctx, { authoritative });
  const activeTerm = terms.find((term) => term.isActive);
  if (!activeTerm) {
    throw new ApiError(
      'ACCOUNT_DISABLED',
      'ยังไม่มีภาคเรียนปัจจุบันที่เปิดใช้งาน กรุณาติดต่อฝ่ายวิชาการ',
    );
  }

  const enrollments = readStudentEnrollmentsByCode(ctx, studentCode, {
    authoritative,
  });
  const activeEnrollment = enrollments.find(
    (entry) => entry.termId === activeTerm.termId,
  );
  if (activeEnrollment) {
    if (activeEnrollment.status !== 'active') {
      throw new ApiError(
        'ACCOUNT_DISABLED',
        'นักเรียนมีสถานะพ้นสภาพหรือลาออกในภาคเรียนปัจจุบัน ไม่สามารถเข้าสู่ระบบได้',
      );
    }
    return { terms, activeTerm, enrollments, activeEnrollment };
  }

  if (enrollments.length > 0) {
    throw new ApiError(
      'ACCOUNT_DISABLED',
      'ไม่พบข้อมูลนักเรียนที่กำลังศึกษาในภาคเรียนปัจจุบัน ไม่สามารถเข้าสู่ระบบได้',
    );
  }

  throw new ApiError('INVALID_CREDENTIALS', 'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง');
}

export function toStudentPortalProfile(
  enrollment: StudentPortalEnrollment,
): StudentPortalProfile {
  return {
    studentCode: enrollment.studentCode,
    fullName: enrollment.fullName,
    gradeLevel: enrollment.gradeLevel,
    room: enrollment.room,
    seatNumber: enrollment.seatNumber,
  };
}

function toAuthenticatedStudent(
  enrollment: StudentPortalEnrollment,
  activeTerm: Pick<StudentPortalTermEntry, 'termId' | 'displayLabel'>,
  scope: StudentSessionScope,
): AuthenticatedStudent {
  return {
    ...toStudentPortalProfile(enrollment),
    termId: activeTerm.termId,
    termDisplayLabel: activeTerm.displayLabel,
    scope,
  };
}

function verifyStudentSession(
  ctx: ServiceContext,
  token: string,
  authoritative = false,
): VerifiedStudentSession {
  const claims = parseAndVerifyStudentToken(ctx, token);
  const { terms, activeTerm, enrollments, activeEnrollment } =
    resolveActiveStudentContext(ctx, claims.sub, authoritative);
  const account = readStudentAccountByCode(ctx, claims.sub, { authoritative });
  const expectedCv = computeCredentialVersion(ctx.crypto, account);
  if (!timingSafeEqualStrings(claims.cv, expectedCv)) {
    throw new ApiError(
      'UNAUTHORIZED',
      'เซสชันนักเรียนถูกยกเลิกเนื่องจากมีการเปลี่ยนรหัสผ่าน กรุณาเข้าสู่ระบบใหม่',
    );
  }
  if (claims.scope === 'active' && isInitialOrResetAccount(account)) {
    throw new ApiError(
      'UNAUTHORIZED',
      'กรุณาเข้าสู่ระบบและตั้งรหัสผ่านใหม่ก่อนใช้งาน',
    );
  }
  return {
    student: toAuthenticatedStudent(activeEnrollment, activeTerm, claims.scope),
    terms,
    enrollments,
    activeTerm,
    activeEnrollment,
    account,
  };
}

export function verifyActiveStudentSession(
  ctx: ServiceContext,
  token: string,
): VerifiedStudentSession {
  const session = verifyStudentSession(ctx, token);
  if (session.student.scope !== 'active') {
    throw new ApiError(
      'FORBIDDEN',
      'กรุณาเปลี่ยนรหัสผ่านใหม่ก่อนเข้าใช้งานพอร์ทัลนักเรียน',
    );
  }
  return session;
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

      const verified = runWithLoginLockout(
        ctx,
        'student',
        studentCode,
        STUDENT_LOCKOUT_POLICY,
        (nowMs, rejectCredentials) => {
          const { activeTerm, activeEnrollment } = resolveActiveStudentContext(
            ctx,
            studentCode,
          );
          const account = readStudentAccountByCode(ctx, studentCode);
          const isInitial = isInitialOrResetAccount(account);

          const passwordValid = isInitial
            ? timingSafeEqualStrings(password, studentCode)
            : verifyPasswordCredential(ctx.crypto, account, password);
          if (!passwordValid) {
            rejectCredentials();
          }
          return { activeTerm, activeEnrollment, account, isInitial, nowMs };
        },
      );

      const scope: StudentSessionScope = verified.isInitial
        ? 'must_change_password'
        : 'active';
      const { token, expiresAt } = signStudentToken(
        ctx,
        studentCode,
        scope,
        verified.account,
        verified.nowMs,
      );

      return {
        token,
        expiresAt,
        student: toAuthenticatedStudent(
          verified.activeEnrollment,
          verified.activeTerm,
          scope,
        ),
      };
    },

    studentGetSession(token: string): AuthenticatedStudent {
      return verifyActiveStudentSession(ctx, token).student;
    },

    studentChangePassword(
      input: StudentChangePasswordInput,
    ): StudentLoginResult {
      // Reject malformed/expired/non-student tokens before acquiring ScriptLock.
      parseAndVerifyStudentToken(ctx, input.token);
      return ctx.store.withLock(() => {
        const { student, account, activeTerm, activeEnrollment } =
          verifyStudentSession(ctx, input.token, true);
        const studentCode = student.studentCode;

        if (student.scope === 'active') {
          if (
            !input.currentPassword ||
            !verifyPasswordCredential(ctx.crypto, account, input.currentPassword)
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
        const { salt: nextSalt, passwordHash: nextHash } =
          mintPasswordCredential(ctx.crypto, input.newPassword);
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
        clearLoginLockout(ctx, 'student', studentCode);

        const nextAccount: StudentAccountCredential = {
          studentCode,
          salt: nextSalt,
          passwordHash: nextHash,
          mustChangePassword: false,
          passwordUpdatedAt: nowIso,
        };
        const { token, expiresAt } = signStudentToken(
          ctx,
          studentCode,
          'active',
          nextAccount,
          nowMs,
        );
        return {
          token,
          expiresAt,
          student: toAuthenticatedStudent(
            activeEnrollment,
            activeTerm,
            'active',
          ),
        };
      });
    },

    listStudentAccounts(token: string): StudentAccountListData {
      requireAuthenticatedRow(ctx, token);
      const activeTerm = readStudentTerms(ctx, { authoritative: true }).find(
        (term) => term.isActive,
      );
      if (!activeTerm) {
        return {
          termId: null,
          termDisplayLabel: '',
          items: [],
        };
      }

      const accountByCode = new Map<string, StudentAccountCredential>();
      for (const accountRow of ctx.store.getRowsOrEmpty('StudentAccounts')) {
        const code = (accountRow.student_code ?? '').trim();
        if (code) {
          accountByCode.set(code, {
            studentCode: code,
            salt: accountRow.salt ?? '',
            passwordHash: accountRow.password_hash ?? '',
            mustChangePassword: accountRow.must_change_password === 'true',
            passwordUpdatedAt: accountRow.password_updated_at ?? '',
          });
        }
      }

      const activeStudents = ctx.store
        .getRows('Students')
        .filter(
          (row) => row.term_id === activeTerm.termId && row.status === 'active',
        )
        .map(toStudentRecord)
        .sort(sortStudents);

      const items: StudentAccountOverview[] = activeStudents.map((student) => {
        const normalizedCode = student.studentCode.trim();
        const account = accountByCode.get(normalizedCode);
        const isDefault = isInitialOrResetAccount(account);
        return {
          studentId: student.id,
          studentCode: normalizedCode,
          fullName: student.fullName,
          gradeLevel: student.gradeLevel,
          room: student.room,
          seatNumber: student.seatNumber,
          passwordStatus: isDefault ? 'default' : 'custom',
        };
      });

      return {
        termId: activeTerm.termId,
        termDisplayLabel: activeTerm.displayLabel,
        items,
      };
    },

    resetStudentPassword(input: ResetStudentPasswordInput): void {
      requireAuthenticatedRow(ctx, input.token);
      const studentCode = input.studentCode.trim();
      if (!studentCode) {
        throw new ApiError('VALIDATION_ERROR', 'กรุณาระบุรหัสนักเรียน');
      }

      ctx.store.withLock(() => {
        const actorRow = requireAuthenticatedRow(ctx, input.token);
        const activeTerm = readStudentTerms(ctx, { authoritative: true }).find(
          (term) => term.isActive,
        );
        if (!activeTerm) {
          throw new ApiError('NOT_FOUND', 'ยังไม่มีภาคเรียนปัจจุบันที่เปิดใช้งาน');
        }

        const studentRow = ctx.store
          .getRows('Students')
          .find(
            (row) =>
              row.term_id === activeTerm.termId &&
              (row.student_code ?? '').trim() === studentCode &&
              row.status === 'active',
          );
        if (!studentRow) {
          throw new ApiError(
            'NOT_FOUND',
            'ไม่พบข้อมูลนักเรียนที่กำลังศึกษาในภาคเรียนปัจจุบัน',
          );
        }

        const nowIso = ctx.clock.now().toISOString();
        ctx.store.upsertRows('StudentAccounts', ['student_code'], [
          {
            student_code: studentCode,
            salt: '',
            password_hash: '',
            must_change_password: 'true',
            password_updated_at: nowIso,
            updated_at: nowIso,
            updated_by: actorRow.user_id ?? '',
          },
        ]);

        clearLoginLockout(ctx, 'student', studentCode);

        appendAuditLog(
          ctx,
          actorRow.user_id ?? '',
          'RESET_STUDENT_PASSWORD',
          studentCode,
          {
            studentCode,
            studentName: studentRow.full_name ?? '',
            gradeLevel: studentRow.grade_level ?? '',
            room: studentRow.room ?? '',
          },
          nowIso,
        );
      });
    },
  };
}
