import {
  ApiError,
  EMPTY_ROOM_ADVISORS,
  type GetRoomScoreReportInput,
  type RoomAdvisorsRecord,
  type RoomScoreReportData,
  type UpdateRoomAdvisorsInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import { getTermRowOrThrow, loadTermSnapshot } from './termSnapshot.js';

export function createRoomReportService(ctx: ServiceContext) {
  const readRoomAdvisors = (
    termId: string,
    gradeLevel: string,
    room: string,
  ): RoomAdvisorsRecord => {
    const row = ctx.store
      .getRowsOrEmpty('RoomAdvisors')
      .find(
        (r) =>
          r.term_id === termId &&
          r.grade_level === gradeLevel &&
          r.room === room,
      );
    if (!row) {
      return { ...EMPTY_ROOM_ADVISORS };
    }
    return {
      advisor1TeacherId: row.advisor1_teacher_id ?? '',
      advisor1Name: row.advisor1_name ?? '',
      advisor2TeacherId: row.advisor2_teacher_id ?? '',
      advisor2Name: row.advisor2_name ?? '',
    };
  };

  return {
    getRoomScoreReport(input: GetRoomScoreReportInput): RoomScoreReportData {
      const accountRow = requireAuthenticatedRow(ctx, input.token);

      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();
      if (!gradeLevel || !room) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'กรุณาเลือกระดับชั้นและห้องเรียนที่ต้องการออกรายงาน',
        );
      }

      const snapshot = loadTermSnapshot(ctx.store, input.termId, {
        includeStudents: true,
        includeTeachers: true,
        includeAssignments: true,
        includeScores: true,
        roomFilter: { gradeLevel, room },
      });

      const viewerRole = accountRow.role === 'admin' ? 'admin' : 'teacher';
      const advisors = readRoomAdvisors(input.termId, gradeLevel, room);
      return snapshot.toRoomScoreReport(gradeLevel, room, viewerRole, advisors);
    },

    updateRoomAdvisors(input: UpdateRoomAdvisorsInput): RoomAdvisorsRecord {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const termRow = getTermRowOrThrow(ctx.store, input.termId);
        if (termRow.is_active !== 'true') {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถแก้ไขครูที่ปรึกษาประจำห้องในภาคเรียนเก่าได้',
          );
        }

        const gradeLevel = input.gradeLevel.trim();
        const room = input.room.trim();
        if (!gradeLevel || !room) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'กรุณาเลือกระดับชั้นและห้องเรียน',
          );
        }

        const record: RoomAdvisorsRecord = {
          advisor1TeacherId: input.advisor1TeacherId.trim(),
          advisor1Name: input.advisor1Name.trim(),
          advisor2TeacherId: input.advisor2TeacherId.trim(),
          advisor2Name: input.advisor2Name.trim(),
        };
        const nowIso = ctx.clock.now().toISOString();

        ctx.store.upsertRows('RoomAdvisors', ['term_id', 'grade_level', 'room'], [
          {
            term_id: input.termId,
            grade_level: gradeLevel,
            room,
            advisor1_teacher_id: record.advisor1TeacherId,
            advisor1_name: record.advisor1Name,
            advisor2_teacher_id: record.advisor2TeacherId,
            advisor2_name: record.advisor2Name,
            updated_at: nowIso,
            updated_by: accountRow.user_id ?? '',
          },
        ]);

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'UPDATE_ROOM_ADVISORS',
          `${input.termId}::${gradeLevel}/${room}`,
          { gradeLevel, room },
          nowIso,
        );

        return record;
      });
    },
  };
}
