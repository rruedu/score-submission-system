import {
  ApiError,
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type CreateTeachingAssignmentInput,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type OverrideUnlocksByPeriod,
  type SaveScoreBatchInput,
  type ScoreValuesByPeriod,
  type StudentScoreRow,
  type SubmissionStatus,
  type SubmissionStatusByPeriod,
  type SubmitGradingPeriodInput,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type UpdateTeachingAssignmentInput,
  type VisiblePeriodInfo,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';
import { sortStudents, toStudentRecord } from './studentRosterService.js';
import { buildTermDto, parsePeriodStatus } from './termPeriodService.js';

function parseJsonRecord<T>(raw: string | undefined, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseMaxScores(row: SheetRow): MaxScoresByPeriod {
  return {
    pre_midterm: Number(row.max_pre_midterm ?? 0),
    midterm: Number(row.max_midterm ?? 0),
    post_midterm: Number(row.max_post_midterm ?? 0),
    final: Number(row.max_final ?? 0),
  };
}

export function parseOverrideUnlocks(row: SheetRow): OverrideUnlocksByPeriod {
  return parseJsonRecord<OverrideUnlocksByPeriod>(row.override_unlock_json, {});
}

export function parseSubmissionStatuses(row: SheetRow): SubmissionStatusByPeriod {
  const parsed = parseJsonRecord<Partial<SubmissionStatusByPeriod>>(
    row.submission_status_json,
    {},
  );
  const normalize = (value: unknown): SubmissionStatus =>
    value === 'draft' || value === 'submitted' ? value : 'not_started';
  return {
    pre_midterm: normalize(parsed.pre_midterm),
    midterm: normalize(parsed.midterm),
    post_midterm: normalize(parsed.post_midterm),
    final: normalize(parsed.final),
  };
}

export function resolveEffectivePeriodStatus(
  termIsActive: boolean,
  globalStatus: GradingPeriodStatus,
  overrideUnlocked: boolean,
): GradingPeriodStatus {
  if (globalStatus === 'hidden') {
    return 'hidden';
  }
  if (!termIsActive) {
    return 'locked';
  }
  if (overrideUnlocked) {
    return 'open';
  }
  return globalStatus;
}

export function buildVisiblePeriods(
  termRow: SheetRow,
  controlRows: readonly SheetRow[],
  maxScores: MaxScoresByPeriod,
  overrideUnlocks: OverrideUnlocksByPeriod,
  submissionStatuses: SubmissionStatusByPeriod,
): VisiblePeriodInfo[] {
  const isActive = termRow.is_active === 'true';
  const controlByKey = new Map<string, GradingPeriodStatus>();
  for (const row of controlRows) {
    if (row.term_id === termRow.term_id) {
      controlByKey.set(row.period_key ?? '', parsePeriodStatus(row.status));
    }
  }

  const visible: VisiblePeriodInfo[] = [];
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const globalStatus = controlByKey.get(periodKey) ?? 'hidden';
    const effective = resolveEffectivePeriodStatus(
      isActive,
      globalStatus,
      Boolean(overrideUnlocks[periodKey]),
    );
    if (effective === 'hidden') {
      continue;
    }
    visible.push({
      periodKey,
      status: effective,
      maxScore: maxScores[periodKey],
      submissionStatus: submissionStatuses[periodKey],
    });
  }
  return visible;
}

export function validateMaxScoresSum(maxScores: MaxScoresByPeriod): void {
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

export function parseScoreCell(raw: string | undefined): number | null {
  if (raw === undefined || raw === null || raw.trim() === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function toAssignmentSummary(
  row: SheetRow,
  termRow: SheetRow,
  controlRows: readonly SheetRow[],
  teacherNameById: Map<string, string>,
  activeStudentCount: number,
): TeachingAssignmentSummary {
  const maxScores = parseMaxScores(row);
  const overrideUnlocks = parseOverrideUnlocks(row);
  const submissionStatuses = parseSubmissionStatuses(row);

  return {
    id: row.assignment_id ?? '',
    termId: row.term_id ?? '',
    teacherId: row.teacher_id ?? '',
    teacherName: teacherNameById.get(row.teacher_id ?? '') ?? '',
    gradeLevel: row.grade_level ?? '',
    room: row.room ?? '',
    subjectCode: row.subject_code ?? '',
    subjectName: row.subject_name ?? '',
    maxScores,
    overrideUnlocks,
    submissionStatuses,
    visiblePeriods: buildVisiblePeriods(
      termRow,
      controlRows,
      maxScores,
      overrideUnlocks,
      submissionStatuses,
    ),
    activeStudentCount,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
  };
}

export function createAssignmentScoreService(ctx: ServiceContext) {
  const getTermRowOrThrow = (termId: string): SheetRow => {
    const row = ctx.store.getRows('Terms').find((t) => t.term_id === termId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
    }
    return row;
  };

  const getAssignmentRowOrThrow = (assignmentId: string): SheetRow => {
    const row = ctx.store
      .getRows('TeachingAssignments')
      .find((a) => a.assignment_id === assignmentId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
    }
    return row;
  };

  const countActiveStudentsByRoom = (termId: string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const row of ctx.store.getRows('Students')) {
      if (row.term_id !== termId || row.status === 'withdrawn') {
        continue;
      }
      const key = `${row.grade_level ?? ''}::${row.room ?? ''}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };

  const getTeacherNameMap = (): Map<string, string> => {
    const map = new Map<string, string>();
    for (const u of ctx.store.getRows('Users')) {
      map.set(u.user_id ?? '', u.full_name ?? '');
    }
    return map;
  };

  const buildDetailInternal = (
    assignmentRow: SheetRow,
    viewerRole: AccountRole,
  ): TeachingAssignmentDetail => {
    const termRow = getTermRowOrThrow(assignmentRow.term_id ?? '');
    const controlRows = ctx.store.getRows('PeriodControls');
    const activeStudents = ctx.store
      .getRows('Students')
      .filter(
        (s) =>
          s.term_id === assignmentRow.term_id &&
          s.grade_level === assignmentRow.grade_level &&
          s.room === assignmentRow.room &&
          s.status !== 'withdrawn',
      )
      .map(toStudentRecord)
      .sort(sortStudents);

    const summary = toAssignmentSummary(
      assignmentRow,
      termRow,
      controlRows,
      getTeacherNameMap(),
      activeStudents.length,
    );
    const visibleKeys = new Set<GradingPeriodKey>(
      summary.visiblePeriods.map((p) => p.periodKey),
    );

    const scoreByStudentId = new Map<string, SheetRow>();
    for (const s of ctx.store.getRows('Scores')) {
      if (s.assignment_id === assignmentRow.assignment_id) {
        scoreByStudentId.set(s.student_id ?? '', s);
      }
    }

    const students: StudentScoreRow[] = activeStudents.map((student) => {
      const rawScore = scoreByStudentId.get(student.id);
      const scores: Partial<ScoreValuesByPeriod> = {};
      for (const key of GRADING_PERIOD_ORDER) {
        if (viewerRole === 'teacher' && !visibleKeys.has(key)) {
          continue;
        }
        scores[key] = parseScoreCell(rawScore?.[key]);
      }
      return {
        studentId: student.id,
        studentCode: student.studentCode,
        fullName: student.fullName,
        seatNumber: student.seatNumber,
        scores,
      };
    });

    const term: AcademicTerm = buildTermDto(termRow, controlRows, viewerRole);
    return {
      assignment: summary,
      term,
      students,
    };
  };

  return {
    listTeachingAssignments(
      token: string,
      termId: string,
    ): TeachingAssignmentSummary[] {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, token);
        const termRow = getTermRowOrThrow(termId);
        const controlRows = ctx.store.getRows('PeriodControls');
        const teacherNameById = getTeacherNameMap();
        const studentCounts = countActiveStudentsByRoom(termId);

        const isTeacher = accountRow.role !== 'admin';
        return ctx.store
          .getRows('TeachingAssignments')
          .filter(
            (row) =>
              row.term_id === termId &&
              (!isTeacher || row.teacher_id === accountRow.user_id),
          )
          .map((row) => {
            const roomKey = `${row.grade_level ?? ''}::${row.room ?? ''}`;
            return toAssignmentSummary(
              row,
              termRow,
              controlRows,
              teacherNameById,
              studentCounts.get(roomKey) ?? 0,
            );
          });
      });
    },

    createTeachingAssignment(
      input: CreateTeachingAssignmentInput,
    ): TeachingAssignmentSummary {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const termRow = getTermRowOrThrow(input.termId);
        if (termRow.is_active !== 'true') {
          throw new ApiError(
            'VALIDATION_ERROR',
            'สามารถสร้างรายวิชาที่สอนได้เฉพาะในภาคเรียนปัจจุบันเท่านั้น',
          );
        }

        const gradeLevel = input.gradeLevel.trim();
        const room = input.room.trim();
        const subjectCode = input.subjectCode.trim();
        const subjectName = input.subjectName.trim();
        if (!gradeLevel || !room || !subjectCode || !subjectName) {
          throw new ApiError(
            'VALIDATION_ERROR',
            'กรุณากรอกระดับชั้น ห้อง รหัสวิชา และชื่อวิชาให้ครบถ้วน',
          );
        }

        const roomHasStudents = ctx.store
          .getRows('Students')
          .some(
            (s) =>
              s.term_id === input.termId &&
              s.grade_level === gradeLevel &&
              s.room === room,
          );
        if (!roomHasStudents) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `ไม่พบห้อง ${gradeLevel}/${room} ในทะเบียนนักเรียนกลางของภาคเรียนนี้`,
          );
        }

        validateMaxScoresSum(input.maxScores);

        const nowIso = ctx.clock.now().toISOString();
        const assignmentId = ctx.crypto.randomId();
        const initialStatuses: SubmissionStatusByPeriod = {
          pre_midterm: 'not_started',
          midterm: 'not_started',
          post_midterm: 'not_started',
          final: 'not_started',
        };
        const row: SheetRow = {
          assignment_id: assignmentId,
          term_id: input.termId,
          teacher_id: accountRow.user_id ?? '',
          grade_level: gradeLevel,
          room,
          subject_code: subjectCode,
          subject_name: subjectName,
          max_pre_midterm: String(input.maxScores.pre_midterm),
          max_midterm: String(input.maxScores.midterm),
          max_post_midterm: String(input.maxScores.post_midterm),
          max_final: String(input.maxScores.final),
          override_unlock_json: '{}',
          submission_status_json: JSON.stringify(initialStatuses),
          created_at: nowIso,
          updated_at: nowIso,
        };

        ctx.store.appendRows('TeachingAssignments', [row]);
        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'CREATE_TEACHING_ASSIGNMENT',
          assignmentId,
          { subjectCode, subjectName, gradeLevel, room },
          nowIso,
        );

        const activeCount =
          countActiveStudentsByRoom(input.termId).get(`${gradeLevel}::${room}`) ?? 0;

        return toAssignmentSummary(
          row,
          termRow,
          ctx.store.getRows('PeriodControls'),
          getTeacherNameMap(),
          activeCount,
        );
      });
    },

    updateTeachingAssignment(
      input: UpdateTeachingAssignmentInput,
    ): TeachingAssignmentSummary {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const assignmentRow = getAssignmentRowOrThrow(input.assignmentId);
        if (
          accountRow.role !== 'admin' &&
          assignmentRow.teacher_id !== accountRow.user_id
        ) {
          throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์แก้ไขรายวิชาที่สอนนี้');
        }

        const termRow = getTermRowOrThrow(assignmentRow.term_id ?? '');
        if (termRow.is_active !== 'true') {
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

        validateMaxScoresSum(input.maxScores);

        const oldMax = parseMaxScores(assignmentRow);
        const overrideUnlocks = parseOverrideUnlocks(assignmentRow);
        const controlRows = ctx.store.getRows('PeriodControls');
        const scoreRows = ctx.store
          .getRows('Scores')
          .filter((s) => s.assignment_id === input.assignmentId);

        for (const periodKey of GRADING_PERIOD_ORDER) {
          const newMax = input.maxScores[periodKey];
          if (newMax === oldMax[periodKey]) {
            continue;
          }

          const globalStatus = parsePeriodStatus(
            controlRows.find(
              (c) =>
                c.term_id === termRow.term_id && c.period_key === periodKey,
            )?.status,
          );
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

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'UPDATE_TEACHING_ASSIGNMENT',
          input.assignmentId,
          { subjectCode, subjectName, maxScores: input.maxScores },
          nowIso,
        );

        const roomKey = `${updatedRow.grade_level ?? ''}::${updatedRow.room ?? ''}`;
        const activeCount =
          countActiveStudentsByRoom(updatedRow.term_id ?? '').get(roomKey) ?? 0;

        return toAssignmentSummary(
          updatedRow,
          termRow,
          controlRows,
          getTeacherNameMap(),
          activeCount,
        );
      });
    },

    getTeachingAssignmentDetail(
      token: string,
      assignmentId: string,
    ): TeachingAssignmentDetail {
      return ctx.store.withLock(() => {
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

        return buildDetailInternal(assignmentRow, viewerRole);
      });
    },

    saveScoreBatch(input: SaveScoreBatchInput): TeachingAssignmentDetail {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const assignmentRow = getAssignmentRowOrThrow(input.assignmentId);
        const viewerRole: AccountRole =
          accountRow.role === 'admin' ? 'admin' : 'teacher';

        if (
          viewerRole !== 'admin' &&
          assignmentRow.teacher_id !== accountRow.user_id
        ) {
          throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์บันทึกคะแนนในรายวิชานี้');
        }

        const termRow = getTermRowOrThrow(assignmentRow.term_id ?? '');
        if (termRow.is_active !== 'true') {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถแก้ไขคะแนนในภาคเรียนเก่าได้',
          );
        }

        const maxScores = parseMaxScores(assignmentRow);
        const overrideUnlocks = parseOverrideUnlocks(assignmentRow);
        const controlRows = ctx.store.getRows('PeriodControls');
        const visiblePeriods = buildVisiblePeriods(
          termRow,
          controlRows,
          maxScores,
          overrideUnlocks,
          parseSubmissionStatuses(assignmentRow),
        );
        const openPeriods = new Set<GradingPeriodKey>(
          visiblePeriods
            .filter((p) => p.status === 'open')
            .map((p) => p.periodKey),
        );

        const activeStudentIds = new Set(
          ctx.store
            .getRows('Students')
            .filter(
              (s) =>
                s.term_id === assignmentRow.term_id &&
                s.grade_level === assignmentRow.grade_level &&
                s.room === assignmentRow.room &&
                s.status !== 'withdrawn',
            )
            .map((s) => s.student_id ?? ''),
        );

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
              'ไม่พบนักเรียนในรายชื่อปัจจุบันของห้องนี้',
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
        const existingScoreRows = ctx.store
          .getRows('Scores')
          .filter((s) => s.assignment_id === input.assignmentId);
        const existingStudentIds = new Set(
          existingScoreRows.map((s) => s.student_id ?? ''),
        );

        if (updatesByStudent.size > 0) {
          ctx.store.updateRows(
            'Scores',
            (row) =>
              row.assignment_id === input.assignmentId &&
              updatesByStudent.has(row.student_id ?? ''),
            (row) => {
              const patch = updatesByStudent.get(row.student_id ?? '') ?? {};
              return {
                ...row,
                ...patch,
                updated_at: nowIso,
                updated_by: accountRow.user_id ?? '',
              };
            },
          );

          const rowsToInsert: SheetRow[] = [];
          for (const [studentId, patch] of updatesByStudent.entries()) {
            if (existingStudentIds.has(studentId)) {
              continue;
            }
            rowsToInsert.push({
              score_id: ctx.crypto.randomId(),
              assignment_id: input.assignmentId,
              student_id: studentId,
              pre_midterm: patch.pre_midterm ?? '',
              midterm: patch.midterm ?? '',
              post_midterm: patch.post_midterm ?? '',
              final: patch.final ?? '',
              updated_at: nowIso,
              updated_by: accountRow.user_id ?? '',
            });
          }
          ctx.store.appendRows('Scores', rowsToInsert);
        }

        const updatedScores = ctx.store
          .getRows('Scores')
          .filter(
            (s) =>
              s.assignment_id === input.assignmentId &&
              activeStudentIds.has(s.student_id ?? ''),
          );
        const nextStatuses = parseSubmissionStatuses(assignmentRow);
        for (const periodKey of touchedPeriods) {
          const hasAnyScore = updatedScores.some(
            (row) => parseScoreCell(row[periodKey]) !== null,
          );
          nextStatuses[periodKey] = hasAnyScore ? 'draft' : 'not_started';
        }

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = {
              ...row,
              submission_status_json: JSON.stringify(nextStatuses),
              updated_at: nowIso,
            };
            return updatedAssignmentRow;
          },
        );

        return buildDetailInternal(updatedAssignmentRow, viewerRole);
      });
    },

    submitGradingPeriod(
      input: SubmitGradingPeriodInput,
    ): TeachingAssignmentDetail {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const assignmentRow = getAssignmentRowOrThrow(input.assignmentId);
        const viewerRole: AccountRole =
          accountRow.role === 'admin' ? 'admin' : 'teacher';

        if (
          viewerRole !== 'admin' &&
          assignmentRow.teacher_id !== accountRow.user_id
        ) {
          throw new ApiError('FORBIDDEN', 'ไม่มีสิทธิ์ยืนยันส่งคะแนนในรายวิชานี้');
        }

        const termRow = getTermRowOrThrow(assignmentRow.term_id ?? '');
        if (termRow.is_active !== 'true') {
          throw new ApiError(
            'VALIDATION_ERROR',
            'ไม่สามารถยืนยันส่งคะแนนในภาคเรียนเก่าได้',
          );
        }

        const detailBefore = buildDetailInternal(assignmentRow, viewerRole);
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
            'ไม่พบรายชื่อนักเรียนสำหรับส่งคะแนน',
          );
        }

        const missingCount = detailBefore.students.filter(
          (s) => s.scores[input.periodKey] === null || s.scores[input.periodKey] === undefined,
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

        let updatedAssignmentRow = assignmentRow;
        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.assignment_id === input.assignmentId,
          (row) => {
            updatedAssignmentRow = {
              ...row,
              submission_status_json: JSON.stringify(nextStatuses),
              updated_at: nowIso,
            };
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

        return buildDetailInternal(updatedAssignmentRow, viewerRole);
      });
    },
  };
}
