import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AccountRole,
  type CreateTeachingAssignmentInput,
  type CreateTeachingAssignmentsInput,
  type DeleteTeachingAssignmentInput,
  type SaveScoreBatchInput,
  type SubmitGradingPeriodInput,
  type TeachingAssignmentDetail,
  type TeachingAssignmentRosterData,
  type TeachingAssignmentRosterStudent,
  type TeachingAssignmentSummary,
  type UpdateTeachingAssignmentInput,
  type UpdateTeachingAssignmentStudentsInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import { SHEET_HEADERS, type SheetRow } from './sheetStore.js';
import {
  assertCanDeleteAssignment,
  buildInitialAssignmentRow,
  computeSubmissionAfterScoreEdit,
  parseScoreCell,
  patchAssignmentEnrolledStudents,
  patchAssignmentMetadata,
  patchSubmissionStatus,
  planScoreBatchUpdates,
  planSubmitGradingPeriod,
  planUpdateAssignmentStudents,
  validateCreateAssignmentsPlan,
  validateEnrolledStudentIdsSelection,
  validateUpdateAssignmentPlan,
} from './teachingAssignmentPolicy.js';
import { getAssignmentRowOrThrow, loadTermSnapshot } from './termSnapshot.js';

export function createAssignmentScoreService(ctx: ServiceContext) {
  const requireOwningTeacherAssignment = (
    token: string,
    assignmentId: string,
    forbiddenMessage: string,
  ): { accountRow: SheetRow; assignmentRow: SheetRow } => {
    const accountRow = requireAuthenticatedRow(ctx, token);
    const assignmentRow = getAssignmentRowOrThrow(ctx.store, assignmentId);
    if (
      accountRow.role !== 'teacher' ||
      assignmentRow.teacher_id !== accountRow.user_id
    ) {
      throw new ApiError('FORBIDDEN', forbiddenMessage);
    }
    return { accountRow, assignmentRow };
  };

  const createAssignmentsBatch = (
    input: CreateTeachingAssignmentsInput,
  ): TeachingAssignmentSummary[] =>
    ctx.store.withLock(() => {
      const accountRow = requireAuthenticatedRow(ctx, input.token);
      if (accountRow.role !== 'teacher') {
        throw new ApiError('FORBIDDEN', 'เฉพาะครูเท่านั้นที่สร้างรายวิชาที่สอนได้');
      }

      const snapshot = loadTermSnapshot(ctx.store, input.termId);
      const teacherId = accountRow.user_id ?? '';
      const plan = validateCreateAssignmentsPlan({
        isTermActive: snapshot.isActive,
        subjectCode: input.subjectCode,
        subjectName: input.subjectName,
        rooms: input.rooms,
        maxScores: input.maxScores,
        teacherId,
        hasRoom: snapshot.hasRoom,
        existingAssignments: snapshot.assignmentRows,
      });

      let normalizedEnrolledIds: string[] | null = null;
      if (input.enrolledStudentIds !== undefined && input.enrolledStudentIds !== null) {
        if (plan.normalizedRooms.length !== 1) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'การเลือกนักเรียนเฉพาะกลุ่มรองรับเฉพาะการสร้างทีละ 1 ห้องเรียน',
          );
        }
        const singleRoom = plan.normalizedRooms[0]!;
        const activeRoomIds = new Set(
          snapshot
            .getActiveStudents(singleRoom.gradeLevel, singleRoom.room)
            .map((student) => student.id),
        );
        normalizedEnrolledIds = validateEnrolledStudentIdsSelection({
          studentScope: 'selected_students',
          enrolledStudentIds: input.enrolledStudentIds,
          activeRoomStudentIds: activeRoomIds,
        });
      }

      ctx.store.ensureSheet(
        'TeachingAssignments',
        SHEET_HEADERS.TeachingAssignments,
      );

      const nowIso = ctx.clock.now().toISOString();
      const rowsToInsert: SheetRow[] = plan.normalizedRooms.map(
        ({ gradeLevel, room }) =>
          buildInitialAssignmentRow({
            assignmentId: ctx.crypto.randomId(),
            termId: input.termId,
            teacherId,
            gradeLevel,
            room,
            subjectCode: plan.subjectCode,
            subjectName: plan.subjectName,
            maxScores: input.maxScores,
            enrolledStudentIds: normalizedEnrolledIds,
            nowIso,
          }),
      );

      ctx.store.appendRows('TeachingAssignments', rowsToInsert);
      appendAuditLog(
        ctx,
        teacherId,
        rowsToInsert.length === 1
          ? 'CREATE_TEACHING_ASSIGNMENT'
          : 'CREATE_TEACHING_ASSIGNMENTS_BATCH',
        rowsToInsert.length === 1
          ? (rowsToInsert[0]?.assignment_id ?? input.termId)
          : input.termId,
        {
          subjectCode: plan.subjectCode,
          subjectName: plan.subjectName,
          rooms: plan.normalizedRooms.map((r) => `${r.gradeLevel}/${r.room}`),
        },
        nowIso,
      );

      return rowsToInsert.map((row) => snapshot.toAssignmentSummary(row));
    });

  return {
    listTeachingAssignments(
      token: string,
      termId: string,
    ): TeachingAssignmentSummary[] {
      const accountRow = requireAuthenticatedRow(ctx, token);
      const snapshot = loadTermSnapshot(ctx.store, termId);

      const isTeacher = accountRow.role !== 'admin';
      return snapshot.assignmentRows
        .filter((row) => !isTeacher || row.teacher_id === accountRow.user_id)
        .map((row) => snapshot.toAssignmentSummary(row));
    },

    createTeachingAssignment(
      input: CreateTeachingAssignmentInput,
    ): TeachingAssignmentSummary {
      return createAssignmentsBatch({
        token: input.token,
        termId: input.termId,
        rooms: [{ gradeLevel: input.gradeLevel, room: input.room }],
        subjectCode: input.subjectCode,
        subjectName: input.subjectName,
        maxScores: input.maxScores,
        enrolledStudentIds: input.enrolledStudentIds,
      })[0]!;
    },

    createTeachingAssignments(
      input: CreateTeachingAssignmentsInput,
    ): TeachingAssignmentSummary[] {
      return createAssignmentsBatch(input);
    },

    updateTeachingAssignment(
      input: UpdateTeachingAssignmentInput,
    ): TeachingAssignmentSummary {
      return ctx.store.withLock(() => {
        const { accountRow, assignmentRow } = requireOwningTeacherAssignment(
          input.token,
          input.assignmentId,
          'ไม่มีสิทธิ์แก้ไขรายวิชาที่สอนนี้',
        );

        const snapshot = loadTermSnapshot(
          ctx.store,
          assignmentRow.term_id ?? '',
          {
            room: {
              gradeLevel: assignmentRow.grade_level ?? '',
              room: assignmentRow.room ?? '',
            },
          },
        );

        const { subjectCode, subjectName } = validateUpdateAssignmentPlan({
          isTermActive: snapshot.isActive,
          assignmentRow,
          teacherId: accountRow.user_id ?? '',
          subjectCode: input.subjectCode,
          subjectName: input.subjectName,
          maxScores: input.maxScores,
          roomAssignments: snapshot.assignmentRows,
          getGlobalPeriodStatus: snapshot.getGlobalPeriodStatus,
          getExistingScoreRows: () => [
            ...snapshot
              .getAssignmentScoresByStudentId(input.assignmentId)
              .values(),
          ],
        });

        const nowIso = ctx.clock.now().toISOString();
        let updatedRow: SheetRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedRow = patchAssignmentMetadata(row, {
              subjectCode,
              subjectName,
              maxScores: input.maxScores,
              nowIso,
            });
            return updatedRow;
          },
        );

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'UPDATE_TEACHING_ASSIGNMENT',
          input.assignmentId,
          { subjectCode, subjectName, maxScores: input.maxScores },
          nowIso,
        );

        return snapshot.toAssignmentSummary(updatedRow);
      });
    },

    getTeachingAssignmentRoster(
      token: string,
      assignmentId: string,
    ): TeachingAssignmentRosterData {
      const accountRow = requireAuthenticatedRow(ctx, token);
      const assignmentRow = getAssignmentRowOrThrow(ctx.store, assignmentId);
      if (
        accountRow.role !== 'admin' &&
        assignmentRow.teacher_id !== accountRow.user_id
      ) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์เข้าถึงรายชื่อนักเรียนในรายวิชานี้');
      }

      const gradeLevel = assignmentRow.grade_level ?? '';
      const room = assignmentRow.room ?? '';
      const snapshot = loadTermSnapshot(
        ctx.store,
        assignmentRow.term_id ?? '',
        {
          room: { gradeLevel, room },
          assignmentId,
        },
      );
      const scoreByStudentId =
        snapshot.getAssignmentScoresByStudentId(assignmentId);
      const roomStudents: TeachingAssignmentRosterStudent[] = snapshot
        .getActiveStudents(gradeLevel, room)
        .map((student) => {
          const scoreRow = scoreByStudentId.get(student.id);
          const hasAnyScore = GRADING_PERIOD_ORDER.some(
            (pk) => parseScoreCell(scoreRow?.[pk]) !== null,
          );
          return {
            studentId: student.id,
            studentCode: student.studentCode,
            fullName: student.fullName,
            seatNumber: student.seatNumber,
            hasAnyScore,
          };
        });

      return {
        assignment: snapshot.toAssignmentSummary(assignmentRow),
        roomStudents,
      };
    },

    updateTeachingAssignmentStudents(
      input: UpdateTeachingAssignmentStudentsInput,
    ): TeachingAssignmentSummary {
      return ctx.store.withLock(() => {
        const { accountRow, assignmentRow } = requireOwningTeacherAssignment(
          input.token,
          input.assignmentId,
          'ไม่มีสิทธิ์แก้ไขรายชื่อนักเรียนในรายวิชานี้',
        );

        const gradeLevel = assignmentRow.grade_level ?? '';
        const room = assignmentRow.room ?? '';
        const snapshot = loadTermSnapshot(
          ctx.store,
          assignmentRow.term_id ?? '',
          {
            room: { gradeLevel, room },
            assignmentId: input.assignmentId,
          },
        );
        const activeRoomStudents = snapshot.getActiveStudents(gradeLevel, room);
        const scoreByStudentId = snapshot.getAssignmentScoresByStudentId(
          input.assignmentId,
        );

        const plan = planUpdateAssignmentStudents({
          isTermActive: snapshot.isActive,
          assignmentRow,
          studentScope: input.studentScope,
          enrolledStudentIds: input.enrolledStudentIds,
          activeRoomStudentIds: activeRoomStudents.map((s) => s.id),
          visiblePeriods: snapshot.toVisiblePeriods(assignmentRow),
          scoreByStudentId,
        });

        ctx.store.ensureSheet(
          'TeachingAssignments',
          SHEET_HEADERS.TeachingAssignments,
        );

        const nowIso = ctx.clock.now().toISOString();
        let updatedRow: SheetRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedRow = patchAssignmentEnrolledStudents(
              row,
              plan.normalizedEnrolledIds,
              plan.submissionStatuses,
              plan.submittedAtByPeriod,
              nowIso,
            );
            return updatedRow;
          },
        );

        const summary = snapshot.toAssignmentSummary(updatedRow);
        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'UPDATE_ASSIGNMENT_STUDENTS',
          input.assignmentId,
          {
            subjectCode: summary.subjectCode,
            gradeLevel: summary.gradeLevel,
            room: summary.room,
            studentScope: summary.studentScope,
            enrolledCount: summary.activeStudentCount,
            roomActiveCount: summary.roomActiveStudentCount,
            revertedPeriods: plan.revertedPeriods,
          },
          nowIso,
        );

        return summary;
      });
    },

    deleteTeachingAssignment(input: DeleteTeachingAssignmentInput): void {
      ctx.store.withLock(() => {
        const { accountRow, assignmentRow } = requireOwningTeacherAssignment(
          input.token,
          input.assignmentId,
          'ไม่มีสิทธิ์ลบรายวิชาที่สอนนี้',
        );

        const snapshot = loadTermSnapshot(
          ctx.store,
          assignmentRow.term_id ?? '',
          { assignmentId: input.assignmentId },
        );

        assertCanDeleteAssignment({
          isTermActive: snapshot.isActive,
          assignmentRow,
          existingScoreRows: [
            ...snapshot
              .getAssignmentScoresByStudentId(input.assignmentId)
              .values(),
          ],
        });

        ctx.store.deleteRows(
          'Scores',
          (row) => row.assignment_id === input.assignmentId,
        );
        ctx.store.deleteRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
        );

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'DELETE_TEACHING_ASSIGNMENT',
          input.assignmentId,
          {
            subjectCode: assignmentRow.subject_code,
            subjectName: assignmentRow.subject_name,
            gradeLevel: assignmentRow.grade_level,
            room: assignmentRow.room,
          },
          ctx.clock.now().toISOString(),
        );
      });
    },

    getTeachingAssignmentDetail(
      token: string,
      assignmentId: string,
    ): TeachingAssignmentDetail {
      const accountRow = requireAuthenticatedRow(ctx, token);
      const assignmentRow = getAssignmentRowOrThrow(ctx.store, assignmentId);
      const viewerRole: AccountRole =
        accountRow.role === 'admin' ? 'admin' : 'teacher';

      if (
        viewerRole !== 'admin' &&
        assignmentRow.teacher_id !== accountRow.user_id
      ) {
        throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์เข้าถึงรายวิชาที่สอนนี้');
      }

      const snapshot = loadTermSnapshot(
        ctx.store,
        assignmentRow.term_id ?? '',
        {
          room: {
            gradeLevel: assignmentRow.grade_level ?? '',
            room: assignmentRow.room ?? '',
          },
          assignmentId,
        },
      );

      return snapshot.toAssignmentDetail(assignmentRow, viewerRole);
    },

    saveScoreBatch(input: SaveScoreBatchInput): TeachingAssignmentDetail {
      return ctx.store.withLock(() => {
        const { accountRow, assignmentRow } = requireOwningTeacherAssignment(
          input.token,
          input.assignmentId,
          'ไม่มีสิทธิ์บันทึกคะแนนในรายวิชานี้',
        );

        const gradeLevel = assignmentRow.grade_level ?? '';
        const room = assignmentRow.room ?? '';
        const snapshot = loadTermSnapshot(
          ctx.store,
          assignmentRow.term_id ?? '',
          {
            room: { gradeLevel, room },
            assignmentId: input.assignmentId,
          },
        );

        const enrolledStudents = snapshot.getEnrolledStudents(assignmentRow);
        const activeStudentIds = enrolledStudents.map((s) => s.id);
        const { touchedPeriods, updatesByStudent } = planScoreBatchUpdates({
          isTermActive: snapshot.isActive,
          assignmentRow,
          visiblePeriods: snapshot.toVisiblePeriods(assignmentRow),
          activeStudentIds: new Set(activeStudentIds),
          updates: input.updates,
        });

        const nowIso = ctx.clock.now().toISOString();
        if (updatesByStudent.size > 0) {
          const scoreEntries: SheetRow[] = [];
          for (const [studentId, patch] of updatesByStudent.entries()) {
            scoreEntries.push({
              score_id: ctx.crypto.randomId(),
              assignment_id: input.assignmentId,
              student_id: studentId,
              ...patch,
              updated_at: nowIso,
              updated_by: accountRow.user_id ?? '',
            });
          }
          ctx.store.upsertRows(
            'Scores',
            ['assignment_id', 'student_id'],
            scoreEntries,
            {
              merge: (existing, incoming) => ({
                ...existing,
                ...incoming,
                score_id: existing.score_id || incoming.score_id || '',
              }),
            },
          );
        }

        const scoreByStudentId = snapshot.reloadAssignmentScores(
          input.assignmentId,
        );
        const { submissionStatuses, submittedAtByPeriod } =
          computeSubmissionAfterScoreEdit({
            assignmentRow,
            touchedPeriods,
            activeStudentIds,
            scoreByStudentId,
          });

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = patchSubmissionStatus(
              row,
              submissionStatuses,
              submittedAtByPeriod,
              nowIso,
            );
            return updatedAssignmentRow;
          },
        );

        return snapshot.toAssignmentDetail(updatedAssignmentRow, 'teacher');
      });
    },

    submitGradingPeriod(
      input: SubmitGradingPeriodInput,
    ): TeachingAssignmentDetail {
      return ctx.store.withLock(() => {
        const { accountRow, assignmentRow } = requireOwningTeacherAssignment(
          input.token,
          input.assignmentId,
          'ไม่มีสิทธิ์ยืนยันส่งคะแนนในรายวิชานี้',
        );

        const snapshot = loadTermSnapshot(
          ctx.store,
          assignmentRow.term_id ?? '',
          {
            room: {
              gradeLevel: assignmentRow.grade_level ?? '',
              room: assignmentRow.room ?? '',
            },
            assignmentId: input.assignmentId,
          },
        );

        const detailBefore = snapshot.toAssignmentDetail(
          assignmentRow,
          'teacher',
        );
        const nowIso = ctx.clock.now().toISOString();
        const { submissionStatuses, submittedAtByPeriod } =
          planSubmitGradingPeriod({
            isTermActive: snapshot.isActive,
            assignmentRow,
            visiblePeriods: detailBefore.assignment.visiblePeriods,
            students: detailBefore.students,
            periodKey: input.periodKey,
            nowIso,
          });

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = patchSubmissionStatus(
              row,
              submissionStatuses,
              submittedAtByPeriod,
              nowIso,
            );
            return updatedAssignmentRow;
          },
        );

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'SUBMIT_PERIOD_SCORES',
          input.assignmentId,
          { periodKey: input.periodKey },
          nowIso,
        );

        return snapshot.toAssignmentDetail(updatedAssignmentRow, 'teacher');
      });
    },
  };
}
