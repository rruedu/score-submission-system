import {
  ApiError,
  type AccountStatus,
  type BulkImportResult,
  type BulkImportTeachersInput,
  type CreateTeacherInput,
  type ResetTeacherPasswordInput,
  type TeacherAccountSummary,
  type UpdateTeacherInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  hashPassword,
  requireAdminRow,
  validatePasswordStrength,
  type ServiceContext,
} from './context.js';
import { clearLoginLockout, staffLockoutKey } from './loginLockout.js';
import type { SheetRow } from './sheetStore.js';
import { invalidateStudentRoomScoresForTeacher } from './studentPortalCache.js';

function toTeacherSummary(row: SheetRow): TeacherAccountSummary {
  return {
    id: row.user_id ?? '',
    username: row.username ?? '',
    fullName: row.full_name ?? '',
    status: row.status === 'disabled' ? 'disabled' : 'active',
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
  };
}

export function createTeacherAccountService(ctx: ServiceContext) {
  return {
    listTeachers(token: string): TeacherAccountSummary[] {
      requireAdminRow(ctx, token);
      return ctx.store
        .getRows('Users')
        .filter((row) => row.role === 'teacher')
        .map(toTeacherSummary);
    },

    createTeacher(input: CreateTeacherInput): TeacherAccountSummary {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const username = input.username.trim();
        const fullName = input.fullName.trim();
        if (!username || !fullName) {
          throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกชื่อผู้ใช้และชื่อ-นามสกุลครู');
        }
        validatePasswordStrength(input.initialPassword);

        const existing = ctx.store
          .getRows('Users')
          .some((row) => row.username === username);
        if (existing) {
          throw new ApiError('CONFLICT', `ชื่อผู้ใช้ "${username}" มีอยู่ในระบบแล้ว`);
        }

        const nowIso = ctx.clock.now().toISOString();
        const salt = ctx.crypto.randomHex(16);
        const passwordHash = hashPassword(ctx.crypto, salt, input.initialPassword);
        const row: SheetRow = {
          user_id: ctx.crypto.randomId(),
          username,
          salt,
          password_hash: passwordHash,
          full_name: fullName,
          role: 'teacher',
          status: 'active',
          created_at: nowIso,
          updated_at: nowIso,
        };

        ctx.store.appendRows('Users', [row]);
        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'CREATE_TEACHER',
          row.user_id ?? '',
          { username, fullName },
          nowIso,
        );

        return toTeacherSummary(row);
      });
    },

    updateTeacher(input: UpdateTeacherInput): TeacherAccountSummary {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const fullName = input.fullName.trim();
        if (!fullName) {
          throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกชื่อ-นามสกุลครู');
        }
        const status: AccountStatus =
          input.status === 'disabled' ? 'disabled' : 'active';

        const targetRow = ctx.store
          .getRows('Users')
          .find((row) => row.user_id === input.teacherId && row.role === 'teacher');
        if (!targetRow) {
          throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครูที่ต้องการแก้ไข');
        }

        const nowIso = ctx.clock.now().toISOString();
        let updatedRow: SheetRow = targetRow;
        ctx.store.updateRows(
          'Users',
          (row) => row.user_id === input.teacherId,
          (row) => {
            updatedRow = {
              ...row,
              full_name: fullName,
              status,
              updated_at: nowIso,
            };
            return updatedRow;
          },
        );

        if ((targetRow.full_name ?? '') !== fullName) {
          invalidateStudentRoomScoresForTeacher(ctx, input.teacherId);
        }

        if (status === 'disabled') {
          ctx.store.deleteRows(
            'Sessions',
            (row) => row.user_id === input.teacherId,
          );
        }

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_TEACHER',
          input.teacherId,
          { fullName, status },
          nowIso,
        );

        return toTeacherSummary(updatedRow);
      });
    },

    resetTeacherPassword(input: ResetTeacherPasswordInput): void {
      ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        validatePasswordStrength(input.newPassword);

        const targetRow = ctx.store
          .getRows('Users')
          .find((row) => row.user_id === input.teacherId && row.role === 'teacher');
        if (!targetRow) {
          throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครู');
        }

        const nowIso = ctx.clock.now().toISOString();
        const nextSalt = ctx.crypto.randomHex(16);
        const nextHash = hashPassword(ctx.crypto, nextSalt, input.newPassword);

        ctx.store.updateRows(
          'Users',
          (row) => row.user_id === input.teacherId,
          (row) => ({
            ...row,
            salt: nextSalt,
            password_hash: nextHash,
            updated_at: nowIso,
          }),
        );

        ctx.store.deleteRows(
          'Sessions',
          (row) => row.user_id === input.teacherId,
        );

        if (targetRow.username) {
          clearLoginLockout(ctx, staffLockoutKey(targetRow.username));
        }

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'RESET_TEACHER_PASSWORD',
          input.teacherId,
          { username: targetRow.username },
          nowIso,
        );
      });
    },

    bulkImportTeachers(input: BulkImportTeachersInput): BulkImportResult {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        if (input.rows.length === 0) {
          throw new ApiError('VALIDATION_ERROR', 'ไม่พบข้อมูลครูสำหรับนำเข้า');
        }

        const existingUsernames = new Set(
          ctx.store.getRows('Users').map((row) => row.username ?? ''),
        );
        const seenBatchUsernames = new Set<string>();
        const nowIso = ctx.clock.now().toISOString();
        const rowsToInsert: SheetRow[] = [];

        for (const item of input.rows) {
          const username = item.username.trim();
          const fullName = item.fullName.trim();
          if (!username || !fullName) {
            throw new ApiError('VALIDATION_ERROR', 'ข้อมูลชื่อผู้ใช้หรือชื่อ-นามสกุลไม่ครบถ้วน');
          }
          validatePasswordStrength(item.password);

          if (existingUsernames.has(username) || seenBatchUsernames.has(username)) {
            throw new ApiError('CONFLICT', `ชื่อผู้ใช้ "${username}" ซ้ำในระบบหรือในไฟล์`);
          }
          seenBatchUsernames.add(username);

          const salt = ctx.crypto.randomHex(16);
          rowsToInsert.push({
            user_id: ctx.crypto.randomId(),
            username,
            salt,
            password_hash: hashPassword(ctx.crypto, salt, item.password),
            full_name: fullName,
            role: 'teacher',
            status: item.status === 'disabled' ? 'disabled' : 'active',
            created_at: nowIso,
            updated_at: nowIso,
          });
        }

        ctx.store.appendRows('Users', rowsToInsert);
        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'BULK_IMPORT_TEACHERS',
          'Users',
          { importedCount: rowsToInsert.length },
          nowIso,
        );

        return { importedCount: rowsToInsert.length };
      });
    },
  };
}
