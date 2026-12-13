import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AdminDashboardData,
  type AuditLogEntry,
  type ConsolidatedExportData,
  type GetConsolidatedExportInput,
  type ListAuditLogsInput,
  type SetPeriodOverrideUnlockInput,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { loadTermSnapshot, parseOverrideUnlocks } from './termSnapshot.js';

export function createAdminDashboardService(ctx: ServiceContext) {
  return {
    getAdminDashboard(token: string, termId: string): AdminDashboardData {
      requireAdminRow(ctx, token);
      const snapshot = loadTermSnapshot(ctx.store, termId, {
        includeStudents: true,
        includeTeachers: true,
        includeAssignments: true,
        includeScores: true,
      });

      return {
        term: snapshot.toTermDto('admin'),
        items: snapshot.toAdminAssignmentRows(),
      };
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

        const snapshot = loadTermSnapshot(ctx.store, targetRow.term_id ?? '', {
          includeStudents: true,
          includeTeachers: true,
          roomFilter: {
            gradeLevel: targetRow.grade_level ?? '',
            room: targetRow.room ?? '',
          },
        });
        if (!snapshot.isActive) {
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

        return snapshot.toAssignmentSummary(updatedRow);
      });
    },

    getConsolidatedExportData(
      input: GetConsolidatedExportInput,
    ): ConsolidatedExportData {
      requireAdminRow(ctx, input.token);
      const gradeLevel = input.gradeLevel.trim();
      const room = input.room.trim();

      const snapshot = loadTermSnapshot(ctx.store, input.termId, {
        includeStudents: true,
        includeTeachers: true,
        includeAssignments: true,
        includeScores: true,
        roomFilter: { gradeLevel, room },
      });

      const assignments: TeachingAssignmentDetail[] =
        snapshot.assignmentRows.map((row) =>
          snapshot.toAssignmentDetail(row, 'admin'),
        );

      return {
        term: snapshot.toTermDto('admin'),
        gradeLevel,
        room,
        assignments,
      };
    },

    listAuditLogs(input: ListAuditLogsInput): AuditLogEntry[] {
      requireAdminRow(ctx, input.token);
      const limit = Math.max(
        1,
        Math.min(500, Math.floor(input.limit ?? 200)),
      );
      const userNameById = new Map<string, string>();
      for (const user of ctx.store.getRows('Users')) {
        userNameById.set(user.user_id ?? '', user.full_name ?? '');
      }

      return ctx.store
        .getRows('AuditLogs')
        .map((row): AuditLogEntry => {
          const actorUserId = row.actor_user_id ?? '';
          return {
            id: row.log_id ?? '',
            actorUserId,
            actorName: userNameById.get(actorUserId) ?? actorUserId,
            actionType: row.action_type ?? '',
            targetEntityId: row.target_entity_id ?? '',
            summaryJson: row.summary_json ?? '{}',
            createdAt: row.created_at ?? '',
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    },
  };
}
