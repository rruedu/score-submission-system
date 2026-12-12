import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AdminAssignmentRow,
  type AdminDashboardData,
  type ConsolidatedExportData,
  type GetConsolidatedExportInput,
  type GradingPeriodKey,
  type PeriodCompletionCount,
  type SetPeriodOverrideUnlockInput,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import {
  buildAssignmentDetail,
  buildTeacherNameMap,
  getTermRowOrThrow,
  parseOverrideUnlocks,
  parseScoreCell,
  toAssignmentSummary,
} from './assignmentQueryHelpers.js';
import {
  appendAuditLog,
  requireAdminRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { buildTermDto } from './termPeriodService.js';

export function createAdminDashboardService(ctx: ServiceContext) {
  return {
    getAdminDashboard(token: string, termId: string): AdminDashboardData {
      return ctx.store.withLock(() => {
        requireAdminRow(ctx, token);
        const termRow = getTermRowOrThrow(ctx, termId);
        const controlRows = ctx.store.getRows('PeriodControls');
        const teacherNames = buildTeacherNameMap(ctx);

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
            const activeIds =
              activeStudentsByRoom.get(roomKey) ?? new Set<string>();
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

        const termRow = getTermRowOrThrow(ctx, targetRow.term_id ?? '');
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
          buildTeacherNameMap(ctx),
          activeCount,
        );
      });
    },

    getConsolidatedExportData(
      input: GetConsolidatedExportInput,
    ): ConsolidatedExportData {
      return ctx.store.withLock(() => {
        requireAdminRow(ctx, input.token);
        const termRow = getTermRowOrThrow(ctx, input.termId);
        const controlRows = ctx.store.getRows('PeriodControls');
        const term = buildTermDto(termRow, controlRows, 'admin');

        const gradeLevel = input.gradeLevel.trim();
        const room = input.room.trim();

        const assignments: TeachingAssignmentDetail[] = ctx.store
          .getRows('TeachingAssignments')
          .filter(
            (a) =>
              a.term_id === input.termId &&
              a.grade_level === gradeLevel &&
              a.room === room,
          )
          .map((aRow) => buildAssignmentDetail(ctx, aRow, 'admin'));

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
