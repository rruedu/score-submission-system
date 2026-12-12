import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type OverrideUnlocksByPeriod,
  type ScoreValuesByPeriod,
  type StudentScoreRow,
  type SubmissionStatus,
  type SubmissionStatusByPeriod,
  type SubmittedAtByPeriod,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type VisiblePeriodInfo,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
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

export function getTermRowOrThrow(ctx: ServiceContext, termId: string): SheetRow {
  const row = ctx.store.getRows('Terms').find((t) => t.term_id === termId);
  if (!row) {
    throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
  }
  return row;
}

export function buildTeacherNameMap(ctx: ServiceContext): Map<string, string> {
  const map = new Map<string, string>();
  for (const u of ctx.store.getRows('Users')) {
    map.set(u.user_id ?? '', u.full_name ?? '');
  }
  return map;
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

export function parseSubmittedAtMap(row: SheetRow): SubmittedAtByPeriod {
  return parseJsonRecord<SubmittedAtByPeriod>(row.submitted_at_json, {});
}

export function parseScoreCell(raw: string | undefined): number | null {
  if (raw === undefined || raw === null || raw.trim() === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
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
  submittedAtByPeriod: SubmittedAtByPeriod,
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
      submittedAt: submittedAtByPeriod[periodKey],
    });
  }
  return visible;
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
  const submittedAtByPeriod = parseSubmittedAtMap(row);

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
    submittedAtByPeriod,
    visiblePeriods: buildVisiblePeriods(
      termRow,
      controlRows,
      maxScores,
      overrideUnlocks,
      submissionStatuses,
      submittedAtByPeriod,
    ),
    activeStudentCount,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
  };
}

export function buildAssignmentDetail(
  ctx: ServiceContext,
  assignmentRow: SheetRow,
  viewerRole: AccountRole,
): TeachingAssignmentDetail {
  const termRow = getTermRowOrThrow(ctx, assignmentRow.term_id ?? '');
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
    buildTeacherNameMap(ctx),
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
}
