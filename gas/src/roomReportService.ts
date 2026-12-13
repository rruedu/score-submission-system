import {
  ApiError,
  type GetRoomScoreReportInput,
  type RoomScoreReportData,
} from '@shared/index.js';
import { requireAuthenticatedRow, type ServiceContext } from './context.js';
import { loadTermSnapshot } from './termSnapshot.js';

export function createRoomReportService(ctx: ServiceContext) {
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
      return snapshot.toRoomScoreReport(gradeLevel, room, viewerRole);
    },
  };
}
