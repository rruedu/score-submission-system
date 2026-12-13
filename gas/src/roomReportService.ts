import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type GetRoomScoreReportInput,
  type GradingPeriodKey,
  type RoomScoreReportAssignment,
  type RoomScoreReportData,
  type RoomScoreReportStudent,
  type ScoreValuesByPeriod,
} from '@shared/index.js';
import {
  buildTeacherNameMap,
  getTermRowOrThrow,
  parseMaxScores,
  parseScoreCell,
  parseSubmissionStatuses,
} from './assignmentQueryHelpers.js';
import { requireAuthenticatedRow, type ServiceContext } from './context.js';
import type { SheetRow } from './sheetStore.js';
import { sortStudents, toStudentRecord } from './studentRosterService.js';
import { buildTermDto, parsePeriodStatus } from './termPeriodService.js';

export function createRoomReportService(ctx: ServiceContext) {
  return {
    getRoomScoreReport(input: GetRoomScoreReportInput): RoomScoreReportData {
      const accountRow = requireAuthenticatedRow(ctx, input.token);
      const termRow = getTermRowOrThrow(ctx, input.termId);

      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();
      if (!gradeLevel || !room) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'กรุณาเลือกระดับชั้นและห้องเรียนที่ต้องการออกรายงาน',
        );
      }

      const controlRows = ctx.store.getRows('PeriodControls');
      const statusByKey = new Map<string, string>();
      for (const row of controlRows) {
        if (row.term_id === input.termId) {
          statusByKey.set(row.period_key ?? '', parsePeriodStatus(row.status));
        }
      }

      const visiblePeriodKeys: GradingPeriodKey[] = GRADING_PERIOD_ORDER.filter(
        (key) => (statusByKey.get(key) ?? 'hidden') !== 'hidden',
      );

      const activeStudents = ctx.store
        .getRows('Students')
        .filter(
          (s) =>
            s.term_id === input.termId &&
            s.grade_level === gradeLevel &&
            s.room === room &&
            s.status !== 'withdrawn',
        )
        .map(toStudentRecord)
        .sort(sortStudents);

      const students: RoomScoreReportStudent[] = activeStudents.map((s) => ({
        studentId: s.id,
        studentCode: s.studentCode,
        fullName: s.fullName,
        seatNumber: s.seatNumber,
      }));

      const teacherNameById = buildTeacherNameMap(ctx);
      const matchingAssignments = ctx.store
        .getRows('TeachingAssignments')
        .filter(
          (a) =>
            a.term_id === input.termId &&
            a.grade_level === gradeLevel &&
            a.room === room,
        )
        .sort(
          (a, b) =>
            (a.subject_code ?? '').localeCompare(b.subject_code ?? '', 'th', {
              numeric: true,
            }) ||
            (a.subject_name ?? '').localeCompare(b.subject_name ?? '', 'th'),
        );

      const assignmentIds = new Set(
        matchingAssignments.map((a) => a.assignment_id ?? ''),
      );
      const scoreByAssignmentAndStudent = new Map<string, SheetRow>();
      for (const sc of ctx.store.getRows('Scores')) {
        const aid = sc.assignment_id ?? '';
        if (!assignmentIds.has(aid)) {
          continue;
        }
        scoreByAssignmentAndStudent.set(`${aid}::${sc.student_id ?? ''}`, sc);
      }

      const assignments: RoomScoreReportAssignment[] = matchingAssignments.map(
        (row) => {
          const assignmentId = row.assignment_id ?? '';
          const scoresByStudentId: Record<
            string,
            Partial<ScoreValuesByPeriod>
          > = {};

          for (const student of students) {
            const rawScore = scoreByAssignmentAndStudent.get(
              `${assignmentId}::${student.studentId}`,
            );
            const scores: Partial<ScoreValuesByPeriod> = {};
            for (const key of visiblePeriodKeys) {
              scores[key] = parseScoreCell(rawScore?.[key]);
            }
            scoresByStudentId[student.studentId] = scores;
          }

          return {
            assignmentId,
            subjectCode: row.subject_code ?? '',
            subjectName: row.subject_name ?? '',
            teacherName: teacherNameById.get(row.teacher_id ?? '') ?? '',
            maxScores: parseMaxScores(row),
            submissionStatuses: parseSubmissionStatuses(row),
            scoresByStudentId,
          };
        },
      );

      const viewerRole = accountRow.role === 'admin' ? 'admin' : 'teacher';
      return {
        term: buildTermDto(termRow, controlRows, viewerRole),
        gradeLevel,
        room,
        visiblePeriodKeys,
        students,
        assignments,
      };
    },
  };
}
