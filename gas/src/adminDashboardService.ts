import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AdminAssignmentRow,
  type AdminDashboardData,
  type ConsolidatedExportData,
  type GetConsolidatedExportInput,
  type GradingPeriodKey,
  type PeriodCompletionCount,
  type ScoreValuesByPeriod,
  type SetPeriodOverrideUnlockInput,
  type StudentScoreRow,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import {
  parseOverrideUnlocks,
  parseScoreCell,
  toAssignmentSummary,
} from './assignmentScoreService.js';
import {
  appendAuditLog,
  requireAdminRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { sortStudents, toStudentRecord } from './studentRosterService.js';
import { buildTermDto } from './termPeriodService.js';

export function createAdminDashboardService(ctx: ServiceContext) {
  const getTermRowOrThrow = (termId: string): SheetRow => {
    const row = ctx.store.getRows('Terms').find((t) => t.term_id === termId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
    }
    return row;
  };

  const buildTeacherNameMap = (): Map<string, string> => {
    const map = new Map<string, string>();
    for (const u of ctx.store.getRows('Users')) {
      map.set(u.user_id ?? '', u.full_name ?? '');
    }
    return map;
  };

  return {
    getAdminDashboard(token: string, termId: string): AdminDashboardData {
      return ctx.store.withLock(() => {
        requireAdminRow(ctx, token);
        const termRow = getTermRowOrThrow(termId);
        const controlRows = ctx.store.getRows('PeriodControls');
        const teacherNames = buildTeacherNameMap();

        const activeStudentsByRoom = new Map<string, Set<string>>();
        for (const s of ctx.store.getRows('Students')) {
          if (s.term_id !== termId || s.status === 'withdrawn') {
            continue;
          }
          const roomKey = `${s.grade_level ?? ''}::${s.room ?? ''}`;
          const set = activeStudentsByRoom.get(roomKey) ?? new Set<string>();
          set.add(s.student_id ?? '');
          activeStudentsByRoom.set(roomKey, set);
        }

        const scoresByAssignment = new Map<string, SheetRow[]>();
        for (const sc of ctx.store.getRows('Scores')) {
          const aid = sc.assignment_id ?? '';
          const list = scoresByAssignment.get(aid) ?? [];
          list.push(sc);
          scoresByAssignment.set(aid, list);
        }

        const items: AdminAssignmentRow[] = ctx.store
          .getRows('TeachingAssignments')
          .filter((row) => row.term_id === termId)
          .map((row) => {
            const roomKey = `${row.grade_level ?? ''}::${row.room ?? ''}`;
            const activeIds = activeStudentsByRoom.get(roomKey) ?? new Set<string>();
            const assignmentScores = (
              scoresByAssignment.get(row.assignment_id ?? '') ?? []
            ).filter((sc) => activeIds.has(sc.student_id ?? ''));

            const completionByPeriod = {} as Record<
              GradingPeriodKey,
              PeriodCompletionCount
            >;
            for (const periodKey of GRADING_PERIOD_ORDER) {
              const enteredCount = assignmentScores.filter(
                (sc) => parseScoreCell(sc[periodKey]) !== null,
              ).length;
              completionByPeriod[periodKey] = {
                enteredCount,
                totalActiveCount: activeIds.size,
              };
            }

            return {
              assignment: toAssignmentSummary(
                row,
                termRow,
                controlRows,
                teacherNames,
                activeIds.size,
              ),
              completionByPeriod,
            };
          });

        return {
          term: buildTermDto(termRow, controlRows, 'admin'),
          items,
        };
      });
    },

    setPeriodOverrideUnlock(
      input: SetPeriodOverrideUnlockInput,
    ): TeachingAssignmentSummary {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        if (!GRADING_PERIOD_ORDER.includes(input.periodKey)) {
          throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
        }

        const targetRow = ctx.store
          .getRows('TeachingAssignments')
          .find((a) => a.assignment_id === input.assignmentId);
        if (!targetRow) {
          throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
        }

        const termRow = getTermRowOrThrow(targetRow.term_id ?? '');
        if (termRow.is_active !== 'true') {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถปลดล็อกเฉพาะรายวิชาในภาคเรียนเก่าได้',
          );
        }

        const nowIso = ctx.clock.now().toISOString();
        const overrides = parseOverrideUnlocks(targetRow);
        if (input.unlocked) {
          overrides[input.periodKey] = true;
        } else {
          delete overrides[input.periodKey];
        }

        let updatedRow = targetRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedRow = {
              ...row,
              override_unlock_json: JSON.stringify(overrides),
              updated_at: nowIso,
            };
            return updatedRow;
          },
        );

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'SET_PERIOD_OVERRIDE',
          input.assignmentId,
          { periodKey: input.periodKey, unlocked: input.unlocked },
          nowIso,
        );

        const activeCount = ctx.store
          .getRows('Students')
          .filter(
            (s) =>
              s.term_id === updatedRow.term_id &&
              s.grade_level === updatedRow.grade_level &&
              s.room === updatedRow.room &&
              s.status !== 'withdrawn',
          ).length;

        return toAssignmentSummary(
          updatedRow,
          termRow,
          ctx.store.getRows('PeriodControls'),
          buildTeacherNameMap(),
          activeCount,
        );
      });
    },

    getConsolidatedExportData(
      input: GetConsolidatedExportInput,
    ): ConsolidatedExportData {
      return ctx.store.withLock(() => {
        requireAdminRow(ctx, input.token);
        const termRow = getTermRowOrThrow(input.termId);
        const controlRows = ctx.store.getRows('PeriodControls');
        const term = buildTermDto(termRow, controlRows, 'admin');
        const teacherNames = buildTeacherNameMap();

        const gradeLevel = input.gradeLevel.trim();
        const room = input.room.trim();

        const roomStudents = ctx.store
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

        const allScores = ctx.store.getRows('Scores');
        const matchingAssignments = ctx.store
          .getRows('TeachingAssignments')
          .filter(
            (a) =>
              a.term_id === input.termId &&
              a.grade_level === gradeLevel &&
              a.room === room,
          );

        const assignments: TeachingAssignmentDetail[] = matchingAssignments.map(
          (aRow) => {
            const scoreByStudent = new Map<string, SheetRow>();
            for (const sc of allScores) {
              if (sc.assignment_id === aRow.assignment_id) {
                scoreByStudent.set(sc.student_id ?? '', sc);
              }
            }
            const students: StudentScoreRow[] = roomStudents.map((st) => {
              const rawScore = scoreByStudent.get(st.id);
              const scores: Partial<ScoreValuesByPeriod> = {};
              for (const key of GRADING_PERIOD_ORDER) {
                scores[key] = parseScoreCell(rawScore?.[key]);
              }
              return {
                studentId: st.id,
                studentCode: st.studentCode,
                fullName: st.fullName,
                seatNumber: st.seatNumber,
                scores,
              };
            });
            return {
              assignment: toAssignmentSummary(
                aRow,
                termRow,
                controlRows,
                teacherNames,
                roomStudents.length,
              ),
              term,
              students,
            };
          },
        );

        return {
          term,
          gradeLevel,
          room,
          assignments,
        };
      });
    },
  };
}
