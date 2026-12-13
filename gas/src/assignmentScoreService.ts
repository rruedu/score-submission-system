import {
  ApiError,
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  normalizeSubjectCode,
  type AccountRole,
  type CreateTeachingAssignmentInput,
  type CreateTeachingAssignmentsInput,
  type DeleteTeachingAssignmentInput,
  type GradingPeriodKey,
  type MaxScoresByPeriod,
  type SaveScoreBatchInput,
  type SubmissionStatusByPeriod,
  type SubmitGradingPeriodInput,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type UpdateTeachingAssignmentInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { invalidateStudentRoomScoresCache } from './studentPortalCache.js';
import {
  loadTermSnapshot,
  parseMaxScores,
  parseOverrideUnlocks,
  parseScoreCell,
  parseSubmissionStatuses,
  parseSubmittedAtMap,
  resolveEffectivePeriodStatus,
  roomKey,
} from './termSnapshot.js';

function validateMaxScoresSum(maxScores: MaxScoresByPeriod): void {
  let sum = 0;
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const value = maxScores[periodKey];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new ApiError(
        'VALIDATION_ERROR',
        `คะแนนเต็มของช่วง ${GRADING_PERIOD_LABELS[periodKey]} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`,
      );
    }
    sum += value;
  }
  if (Math.abs(sum - 100) > 1e-6) {
    throw new ApiError(
      'VALIDATION_ERROR',
      `ผลรวมคะแนนเต็มทั้ง 4 ช่วงต้องเท่ากับ 100 (ปัจจุบันรวมได้ ${sum})`,
    );
  }
}

export function createAssignmentScoreService(ctx: ServiceContext) {
  const getAssignmentRowOrThrow = (assignmentId: string): SheetRow => {
    const row = ctx.store
      .getRows('TeachingAssignments')
      .find((a) => a.assignment_id === assignmentId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
    }
    return row;
  };

  const requireOwningTeacherAssignment = (
    token: string,
    assignmentId: string,
    forbiddenMessage: string,
  ): { accountRow: SheetRow; assignmentRow: SheetRow } => {
    const accountRow = requireAuthenticatedRow(ctx, token);
    const assignmentRow = getAssignmentRowOrThrow(assignmentId);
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

      const subjectCode = input.subjectCode.trim();
      const subjectName = input.subjectName.trim();

      const snapshot = loadTermSnapshot(ctx.store, input.termId, {
        includeStudents: true,
        includeTeachers: true,
        includeAssignments: true,
      });
      if (!snapshot.isActive) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'สามารถสร้างรายวิชาที่สอนได้เฉพาะในภาคเรียนปัจจุบันเท่านั้น',
        );
      }

      if (!subjectCode || !subjectName) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'กรุณากรอกระดับชั้น ห้อง รหัสวิชา และชื่อวิชาให้ครบถ้วน',
        );
      }
      if (input.rooms.length === 0) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'กรุณาเลือกอย่างน้อย 1 ห้องเรียน',
        );
      }

      const normalizedRooms = input.rooms.map((target) => ({
        gradeLevel: target.gradeLevel.trim(),
        room: target.room.trim(),
      }));
      const seenRooms = new Set<string>();
      for (const { gradeLevel, room } of normalizedRooms) {
        if (!gradeLevel || !room) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'กรุณากรอกระดับชั้น ห้อง รหัสวิชา และชื่อวิชาให้ครบถ้วน',
          );
        }
        const key = roomKey(gradeLevel, room);
        if (seenRooms.has(key)) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `เลือกห้อง ${gradeLevel}/${room} ซ้ำกันในรายการเดียวกัน`,
          );
        }
        seenRooms.add(key);
        if (!snapshot.hasRoom(gradeLevel, room)) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ไม่พบห้อง ${gradeLevel}/${room} ในทะเบียนนักเรียนกลางของภาคเรียนนี้`,
          );
        }
      }

      validateMaxScoresSum(input.maxScores);

      const teacherId = accountRow.user_id ?? '';
      const normalizedCode = normalizeSubjectCode(subjectCode);
      const existingTeacherRoomCodes = new Set(
        snapshot.assignmentRows
          .filter((a) => a.teacher_id === teacherId)
          .map(
            (a) =>
              `${roomKey(a.grade_level ?? '', a.room ?? '')}::${normalizeSubjectCode(a.subject_code ?? '')}`,
          ),
      );
      for (const { gradeLevel, room } of normalizedRooms) {
        const dupKey = `${roomKey(gradeLevel, room)}::${normalizedCode}`;
        if (existingTeacherRoomCodes.has(dupKey)) {
          throw new ApiError(
            'CONFLICT',
            `คุณมีรายวิชา ${subjectCode} ในห้อง ${gradeLevel}/${room} ของภาคเรียนนี้อยู่แล้ว`,
          );
        }
      }

      const nowIso = ctx.clock.now().toISOString();
      const initialStatuses: SubmissionStatusByPeriod = {
        pre_midterm: 'not_started',
        midterm: 'not_started',
        post_midterm: 'not_started',
        final: 'not_started',
      };
      const statusJson = JSON.stringify(initialStatuses);
      const rowsToInsert: SheetRow[] = normalizedRooms.map(
        ({ gradeLevel, room }) => ({
          assignment_id: ctx.crypto.randomId(),
          term_id: input.termId,
          teacher_id: teacherId,
          grade_level: gradeLevel,
          room,
          subject_code: subjectCode,
          subject_name: subjectName,
          max_pre_midterm: String(input.maxScores.pre_midterm),
          max_midterm: String(input.maxScores.midterm),
          max_post_midterm: String(input.maxScores.post_midterm),
          max_final: String(input.maxScores.final),
          override_unlock_json: '{}',
          submission_status_json: statusJson,
          submitted_at_json: '{}',
          created_at: nowIso,
          updated_at: nowIso,
        }),
      );

      ctx.store.appendRows('TeachingAssignments', rowsToInsert);
      for (const { gradeLevel, room } of normalizedRooms) {
        invalidateStudentRoomScoresCache(ctx, input.termId, gradeLevel, room);
      }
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
          subjectCode,
          subjectName,
          rooms: normalizedRooms.map((r) => `${r.gradeLevel}/${r.room}`),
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
      const snapshot = loadTermSnapshot(ctx.store, termId, {
        includeStudents: true,
        includeTeachers: true,
        includeAssignments: true,
      });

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
            includeStudents: true,
            includeTeachers: true,
            includeAssignments: true,
            includeScores: true,
            roomFilter: {
              gradeLevel: assignmentRow.grade_level ?? '',
              room: assignmentRow.room ?? '',
            },
          },
        );
        if (!snapshot.isActive) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถแก้ไขรายวิชาในภาคเรียนเก่าได้',
          );
        }

        const subjectCode = input.subjectCode.trim();
        const subjectName = input.subjectName.trim();
        if (!subjectCode || !subjectName) {
          throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกรหัสวิชาและชื่อวิชา');
        }

        const normalizedCode = normalizeSubjectCode(subjectCode);
        const duplicateInRoom = snapshot.assignmentRows.some(
          (a) =>
            a.assignment_id !== input.assignmentId &&
            a.teacher_id === accountRow.user_id &&
            normalizeSubjectCode(a.subject_code ?? '') === normalizedCode,
        );
        if (duplicateInRoom) {
          throw new ApiError(
            'CONFLICT',
            `คุณมีรายวิชา ${subjectCode} ในห้อง ${assignmentRow.grade_level}/${assignmentRow.room} ของภาคเรียนนี้อยู่แล้ว`,
          );
        }

        validateMaxScoresSum(input.maxScores);

        const oldMax = parseMaxScores(assignmentRow);
        const overrideUnlocks = parseOverrideUnlocks(assignmentRow);
        const scoreRows = [
          ...snapshot.getAssignmentScoresByStudentId(input.assignmentId).values(),
        ];

        for (const periodKey of GRADING_PERIOD_ORDER) {
          const newMax = input.maxScores[periodKey];
          if (newMax === oldMax[periodKey]) {
            continue;
          }

          const globalStatus = snapshot.getGlobalPeriodStatus(periodKey);
          const effective = resolveEffectivePeriodStatus(
            true,
            globalStatus,
            Boolean(overrideUnlocks[periodKey]),
          );
          if (effective === 'locked') {
            throw new ApiError(
              'VALIDATION_ERROR',
              `ไม่สามารถแก้ไขคะแนนเต็มของช่วง ${GRADING_PERIOD_LABELS[periodKey]} ได้เนื่องจากปิดรับแล้ว`,
            );
          }

          for (const scoreRow of scoreRows) {
            const value = parseScoreCell(scoreRow[periodKey]);
            if (value !== null && value > newMax) {
              throw new ApiError(
                'VALIDATION_ERROR',
                `ไม่สามารถลดคะแนนเต็มของช่วง ${GRADING_PERIOD_LABELS[periodKey]} ต่ำกว่าคะแนนที่กรอกไปแล้ว (${value})`,
              );
            }
          }
        }

        const nowIso = ctx.clock.now().toISOString();
        let updatedRow: SheetRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedRow = {
              ...row,
              subject_code: subjectCode,
              subject_name: subjectName,
              max_pre_midterm: String(input.maxScores.pre_midterm),
              max_midterm: String(input.maxScores.midterm),
              max_post_midterm: String(input.maxScores.post_midterm),
              max_final: String(input.maxScores.final),
              updated_at: nowIso,
            };
            return updatedRow;
          },
        );
        invalidateStudentRoomScoresCache(
          ctx,
          assignmentRow.term_id ?? '',
          assignmentRow.grade_level ?? '',
          assignmentRow.room ?? '',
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
          {
            includeControls: false,
            includeScores: true,
            assignmentIdFilter: input.assignmentId,
          },
        );
        if (!snapshot.isActive) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถลบรายวิชาในภาคเรียนเก่าได้',
          );
        }

        const statuses = parseSubmissionStatuses(assignmentRow);
        if (GRADING_PERIOD_ORDER.some((pk) => statuses[pk] === 'submitted')) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถลบรายวิชาที่ยืนยันส่งคะแนนไปแล้วได้',
          );
        }

        const scoreRows = [
          ...snapshot.getAssignmentScoresByStudentId(input.assignmentId).values(),
        ];
        const hasAnyNumericScore = scoreRows.some((row) =>
          GRADING_PERIOD_ORDER.some((pk) => parseScoreCell(row[pk]) !== null),
        );
        if (hasAnyNumericScore) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถลบรายวิชาที่มีการบันทึกคะแนนแล้วได้',
          );
        }

        ctx.store.deleteRows(
          'Scores',
          (row) => row.assignment_id === input.assignmentId,
        );
        ctx.store.deleteRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
        );
        invalidateStudentRoomScoresCache(
          ctx,
          assignmentRow.term_id ?? '',
          assignmentRow.grade_level ?? '',
          assignmentRow.room ?? '',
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
      const assignmentRow = getAssignmentRowOrThrow(assignmentId);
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
          includeStudents: true,
          includeTeachers: true,
          includeScores: true,
          roomFilter: {
            gradeLevel: assignmentRow.grade_level ?? '',
            room: assignmentRow.room ?? '',
          },
          assignmentIdFilter: assignmentId,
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
            includeStudents: true,
            includeTeachers: true,
            roomFilter: { gradeLevel, room },
          },
        );
        if (!snapshot.isActive) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถแก้ไขคะแนนในภาคเรียนเก่าได้',
          );
        }

        const maxScores = parseMaxScores(assignmentRow);
        const visiblePeriods = snapshot.toVisiblePeriods(assignmentRow);
        const openPeriods = new Set<GradingPeriodKey>(
          visiblePeriods
            .filter((p) => p.status === 'open')
            .map((p) => p.periodKey),
        );

        const activeStudents = snapshot.getActiveStudents(gradeLevel, room);
        const activeStudentIds = new Set(activeStudents.map((s) => s.id));

        const touchedPeriods = new Set<GradingPeriodKey>();
        const updatesByStudent = new Map<
          string,
          Partial<Record<GradingPeriodKey, string>>
        >();

        for (const update of input.updates) {
          if (!GRADING_PERIOD_ORDER.includes(update.periodKey)) {
            throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
          }
          if (!openPeriods.has(update.periodKey)) {
            throw new ApiError(
              'VALIDATION_ERROR',
              `ช่วงคะแนน ${GRADING_PERIOD_LABELS[update.periodKey]} ไม่ได้เปิดให้กรอกคะแนน`,
            );
          }
          if (!activeStudentIds.has(update.studentId)) {
            throw new ApiError(
              'VALIDATION_ERROR',
              'ไม่พบนักเรียนในห้องเรียนปัจจุบันของรายวิชานี้',
            );
          }
          if (update.value !== null) {
            const max = maxScores[update.periodKey];
            if (
              typeof update.value !== 'number' ||
              !Number.isFinite(update.value) ||
              update.value < 0 ||
              update.value > max
            ) {
              throw new ApiError(
                'VALIDATION_ERROR',
                `คะแนนช่วง ${GRADING_PERIOD_LABELS[update.periodKey]} ต้องอยู่ระหว่าง 0 ถึง ${max}`,
              );
            }
          }

          touchedPeriods.add(update.periodKey);
          const studentUpdates = updatesByStudent.get(update.studentId) ?? {};
          studentUpdates[update.periodKey] =
            update.value === null ? '' : String(update.value);
          updatesByStudent.set(update.studentId, studentUpdates);
        }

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
        const nextStatuses = parseSubmissionStatuses(assignmentRow);
        const nextSubmittedAt = parseSubmittedAtMap(assignmentRow);
        for (const periodKey of touchedPeriods) {
          const hasAnyScore = activeStudents.some(
            (student) =>
              parseScoreCell(scoreByStudentId.get(student.id)?.[periodKey]) !==
              null,
          );
          nextStatuses[periodKey] = hasAnyScore ? 'draft' : 'not_started';
          delete nextSubmittedAt[periodKey];
        }

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = {
              ...row,
              submission_status_json: JSON.stringify(nextStatuses),
              submitted_at_json: JSON.stringify(nextSubmittedAt),
              updated_at: nowIso,
            };
            return updatedAssignmentRow;
          },
        );
        invalidateStudentRoomScoresCache(
          ctx,
          assignmentRow.term_id ?? '',
          assignmentRow.grade_level ?? '',
          assignmentRow.room ?? '',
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
            includeStudents: true,
            includeTeachers: true,
            includeScores: true,
            roomFilter: {
              gradeLevel: assignmentRow.grade_level ?? '',
              room: assignmentRow.room ?? '',
            },
            assignmentIdFilter: input.assignmentId,
          },
        );
        if (!snapshot.isActive) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถยืนยันส่งคะแนนในภาคเรียนเก่าได้',
          );
        }

        const detailBefore = snapshot.toAssignmentDetail(
          assignmentRow,
          'teacher',
        );
        const periodInfo = detailBefore.assignment.visiblePeriods.find(
          (p) => p.periodKey === input.periodKey,
        );
        if (!periodInfo || periodInfo.status !== 'open') {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ช่วงคะแนน ${GRADING_PERIOD_LABELS[input.periodKey]} ไม่ได้เปิดให้ส่งคะแนน`,
          );
        }

        if (detailBefore.students.length === 0) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่พบนักเรียนสำหรับส่งคะแนน',
          );
        }

        const missingCount = detailBefore.students.filter(
          (s) =>
            s.scores[input.periodKey] === null ||
            s.scores[input.periodKey] === undefined,
        ).length;
        if (missingCount > 0) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ยังกรอกคะแนนไม่ครบทุกคน (เหลือ ${missingCount} คน) จึงยังไม่สามารถยืนยันส่งได้`,
          );
        }

        const nowIso = ctx.clock.now().toISOString();
        const nextStatuses = parseSubmissionStatuses(assignmentRow);
        nextStatuses[input.periodKey] = 'submitted';
        const nextSubmittedAt = parseSubmittedAtMap(assignmentRow);
        nextSubmittedAt[input.periodKey] = nowIso;

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = {
              ...row,
              submission_status_json: JSON.stringify(nextStatuses),
              submitted_at_json: JSON.stringify(nextSubmittedAt),
              updated_at: nowIso,
            };
            return updatedAssignmentRow;
          },
        );
        invalidateStudentRoomScoresCache(
          ctx,
          assignmentRow.term_id ?? '',
          assignmentRow.grade_level ?? '',
          assignmentRow.room ?? '',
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
