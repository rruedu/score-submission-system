import {
  ApiError,
  type BulkImportResult,
  type BulkImportStudentsInput,
  type CopyStudentsFromTermInput,
  type CopyStudentsResult,
  type ListStudentsInput,
  type RoomOption,
  type StudentRecord,
  type StudentStatus,
  type UpsertStudentInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { invalidateStudentRosterCache } from './studentPortalCache.js';
import {
  getTermRowOrThrow,
  loadTermSnapshot,
  sortStudents,
  toStudentRecord,
} from './termSnapshot.js';

export function createStudentRosterService(ctx: ServiceContext) {
  return {
    listStudents(input: ListStudentsInput): StudentRecord[] {
      requireAdminRow(ctx, input.token);
      const gradeFilter = input.gradeLevel?.trim();
      const roomFilter = input.room?.trim();

      return ctx.store
        .getRows('Students')
        .filter(
          (row) =>
            row.term_id === input.termId &&
            (!gradeFilter || row.grade_level === gradeFilter) &&
            (!roomFilter || row.room === roomFilter),
        )
        .map(toStudentRecord)
        .sort(sortStudents);
    },

    listAvailableRooms(token: string, termId: string): RoomOption[] {
      requireAuthenticatedRow(ctx, token);
      return loadTermSnapshot(ctx.store, termId, {
        includeControls: false,
        includeStudents: true,
      }).listRoomOptions();
    },

    upsertStudent(input: UpsertStudentInput): StudentRecord {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        getTermRowOrThrow(ctx.store, input.termId);

        const studentCode = input.studentCode.trim();
        const fullName = input.fullName.trim();
        const gradeLevel = input.gradeLevel.trim();
        const room = input.room.trim();
        const status: StudentStatus =
          input.status === 'withdrawn' ? 'withdrawn' : 'active';

        if (
          !studentCode ||
          !fullName ||
          !gradeLevel ||
          !room ||
          !Number.isFinite(input.seatNumber) ||
          input.seatNumber < 0
        ) {
          throw new ApiError('VALIDATION_ERROR', 'ข้อมูลนักเรียนไม่ครบถ้วนหรือไม่ถูกต้อง');
        }

        const existingTermRows = ctx.store
          .getRows('Students')
          .filter((row) => row.term_id === input.termId);

        const duplicateCode = existingTermRows.some(
          (row) =>
            row.student_code === studentCode && row.student_id !== input.studentId,
        );
        if (duplicateCode) {
          throw new ApiError(
            'CONFLICT',
            `รหัสนักเรียน "${studentCode}" ซ้ำในภาคเรียนนี้`,
          );
        }

        const nowIso = ctx.clock.now().toISOString();

        if (input.studentId) {
          let updatedRow: SheetRow | null = null;
          let previousStudentCode = '';
          ctx.store.updateRows(
            'Students',
            (row) => row.student_id === input.studentId,
            (row) => {
              previousStudentCode = (row.student_code ?? '').trim();
              updatedRow = {
                ...row,
                term_id: input.termId,
                student_code: studentCode,
                full_name: fullName,
                grade_level: gradeLevel,
                room,
                seat_number: String(input.seatNumber),
                status,
                updated_at: nowIso,
              };
              return updatedRow;
            },
          );

          if (!updatedRow) {
            throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลนักเรียนที่ต้องการแก้ไข');
          }

          invalidateStudentRosterCache(ctx, [previousStudentCode, studentCode]);

          appendAuditLog(
            ctx,
            adminRow.user_id ?? '',
            'UPDATE_STUDENT',
            input.studentId,
            { studentCode, fullName, gradeLevel, room, status },
            nowIso,
          );
          return toStudentRecord(updatedRow);
        }

        const studentId = ctx.crypto.randomId();
        const newRow: SheetRow = {
          student_id: studentId,
          term_id: input.termId,
          student_code: studentCode,
          full_name: fullName,
          grade_level: gradeLevel,
          room,
          seat_number: String(input.seatNumber),
          status,
          created_at: nowIso,
          updated_at: nowIso,
        };
        ctx.store.appendRows('Students', [newRow]);
        invalidateStudentRosterCache(ctx, studentCode);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'CREATE_STUDENT',
          studentId,
          { studentCode, fullName, gradeLevel, room, status },
          nowIso,
        );
        return toStudentRecord(newRow);
      });
    },

    bulkImportStudents(input: BulkImportStudentsInput): BulkImportResult {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        getTermRowOrThrow(ctx.store, input.termId);

        if (input.rows.length === 0) {
          throw new ApiError('VALIDATION_ERROR', 'ไม่พบข้อมูลนักเรียนสำหรับนำเข้า');
        }

        const existingCodes = new Set(
          ctx.store
            .getRows('Students')
            .filter((row) => row.term_id === input.termId)
            .map((row) => row.student_code ?? ''),
        );
        const batchCodes = new Set<string>();
        const nowIso = ctx.clock.now().toISOString();
        const rowsToInsert: SheetRow[] = [];

        for (const item of input.rows) {
          const studentCode = item.studentCode.trim();
          const fullName = item.fullName.trim();
          const gradeLevel = item.gradeLevel.trim();
          const room = item.room.trim();
          if (
            !studentCode ||
            !fullName ||
            !gradeLevel ||
            !room ||
            !Number.isFinite(item.seatNumber) ||
            item.seatNumber < 0
          ) {
            throw new ApiError('VALIDATION_ERROR', 'ข้อมูลนักเรียนในไฟล์ไม่ครบถ้วน');
          }
          if (existingCodes.has(studentCode) || batchCodes.has(studentCode)) {
            throw new ApiError(
              'CONFLICT',
              `รหัสนักเรียน "${studentCode}" ซ้ำในภาคเรียนนี้หรือในไฟล์`,
            );
          }
          batchCodes.add(studentCode);

          rowsToInsert.push({
            student_id: ctx.crypto.randomId(),
            term_id: input.termId,
            student_code: studentCode,
            full_name: fullName,
            grade_level: gradeLevel,
            room,
            seat_number: String(item.seatNumber),
            status: item.status === 'withdrawn' ? 'withdrawn' : 'active',
            created_at: nowIso,
            updated_at: nowIso,
          });
        }

        ctx.store.appendRows('Students', rowsToInsert);
        invalidateStudentRosterCache(
          ctx,
          rowsToInsert.map((row) => row.student_code ?? ''),
        );
        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'BULK_IMPORT_STUDENTS',
          input.termId,
          { importedCount: rowsToInsert.length },
          nowIso,
        );

        return { importedCount: rowsToInsert.length };
      });
    },

    copyStudentsFromTerm(input: CopyStudentsFromTermInput): CopyStudentsResult {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        if (input.sourceTermId === input.targetTermId) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ภาคเรียนต้นทางและภาคเรียนปลายทางต้องเป็นคนละภาคเรียน',
          );
        }
        getTermRowOrThrow(ctx.store, input.sourceTermId);
        getTermRowOrThrow(ctx.store, input.targetTermId);

        const allStudents = ctx.store.getRows('Students');
        const targetCodes = new Set(
          allStudents
            .filter((row) => row.term_id === input.targetTermId)
            .map((row) => row.student_code ?? ''),
        );
        const sourceActive = allStudents.filter(
          (row) =>
            row.term_id === input.sourceTermId && row.status !== 'withdrawn',
        );

        const nowIso = ctx.clock.now().toISOString();
        const rowsToInsert: SheetRow[] = [];
        let skippedCount = 0;

        for (const student of sourceActive) {
          const code = student.student_code ?? '';
          if (!code || targetCodes.has(code)) {
            skippedCount += 1;
            continue;
          }
          targetCodes.add(code);
          rowsToInsert.push({
            student_id: ctx.crypto.randomId(),
            term_id: input.targetTermId,
            student_code: code,
            full_name: student.full_name ?? '',
            grade_level: student.grade_level ?? '',
            room: student.room ?? '',
            seat_number: student.seat_number ?? '0',
            status: 'active',
            created_at: nowIso,
            updated_at: nowIso,
          });
        }

        if (rowsToInsert.length > 0) {
          ctx.store.appendRows('Students', rowsToInsert);
          invalidateStudentRosterCache(
            ctx,
            rowsToInsert.map((row) => row.student_code ?? ''),
          );
        }

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'COPY_STUDENTS_FROM_TERM',
          input.targetTermId,
          {
            sourceTermId: input.sourceTermId,
            copiedCount: rowsToInsert.length,
            skippedCount,
          },
          nowIso,
        );

        return { copiedCount: rowsToInsert.length, skippedCount };
      });
    },
  };
}
