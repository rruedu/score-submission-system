import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type AdminAssignmentRow,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type OverrideUnlocksByPeriod,
  type PeriodCompletionCount,
  type PeriodControl,
  type RoomAdvisorsRecord,
  type RoomOption,
  type RoomScoreReportAssignment,
  type RoomScoreReportData,
  type RoomScoreReportStudent,
  type ScoreValuesByPeriod,
  type StudentRecord,
  type StudentScoreRow,
  type SubmissionStatus,
  type SubmissionStatusByPeriod,
  type SubmittedAtByPeriod,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type VisiblePeriodInfo,
} from '@shared/index.js';
import type { SheetRow, SheetStore } from './sheetStore.js';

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

export function roomKey(gradeLevel: string, room: string): string {
  return `${gradeLevel}::${room}`;
}

export function toStudentRecord(row: SheetRow): StudentRecord {
  const parsedSeat = Number(row.seat_number ?? '0');
  return {
    id: row.student_id ?? '',
    termId: row.term_id ?? '',
    studentCode: row.student_code ?? '',
    fullName: row.full_name ?? '',
    gradeLevel: row.grade_level ?? '',
    room: row.room ?? '',
    seatNumber: Number.isFinite(parsedSeat) ? parsedSeat : 0,
    status: row.status === 'withdrawn' ? 'withdrawn' : 'active',
  };
}

export function sortStudents(a: StudentRecord, b: StudentRecord): number {
  return (
    a.gradeLevel.localeCompare(b.gradeLevel, 'th') ||
    a.room.localeCompare(b.room, 'th', { numeric: true }) ||
    a.seatNumber - b.seatNumber ||
    a.studentCode.localeCompare(b.studentCode, 'en', { numeric: true })
  );
}

export function compareAssignmentRows(a: SheetRow, b: SheetRow): number {
  return (
    (a.subject_code ?? '').localeCompare(b.subject_code ?? '', 'th', {
      numeric: true,
    }) ||
    (a.subject_name ?? '').localeCompare(b.subject_name ?? '', 'th')
  );
}

export function parsePeriodStatus(
  raw: string | undefined,
): GradingPeriodStatus {
  if (raw === 'open' || raw === 'locked') {
    return raw;
  }
  return 'hidden';
}

export function parseStudentReleased(raw: string | undefined): boolean {
  return raw?.trim().toLowerCase() === 'true';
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

export function parseSubmissionStatuses(
  row: SheetRow,
): SubmissionStatusByPeriod {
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

export function getTermRowOrThrow(store: SheetStore, termId: string): SheetRow {
  const row = store.getRows('Terms').find((t) => t.term_id === termId);
  if (!row) {
    throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
  }
  return row;
}

export function indexPeriodControlsByTerm(
  controlRows: readonly SheetRow[],
): Map<string, Map<GradingPeriodKey, SheetRow>> {
  const byTerm = new Map<string, Map<GradingPeriodKey, SheetRow>>();
  for (const row of controlRows) {
    const termId = row.term_id ?? '';
    const periodKey = row.period_key as GradingPeriodKey | undefined;
    if (!termId || !periodKey) {
      continue;
    }
    let termMap = byTerm.get(termId);
    if (!termMap) {
      termMap = new Map<GradingPeriodKey, SheetRow>();
      byTerm.set(termId, termMap);
    }
    termMap.set(periodKey, row);
  }
  return byTerm;
}

export function buildTermDtoFromControlMap(
  termRow: SheetRow,
  controlByKey: ReadonlyMap<GradingPeriodKey, SheetRow> | undefined,
  viewerRole: AccountRole,
): AcademicTerm {
  const isActive = termRow.is_active === 'true';
  const periodControls: PeriodControl[] = [];
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const rawControl = controlByKey?.get(periodKey);
    const rawStatus = parsePeriodStatus(rawControl?.status);
    const studentReleased = parseStudentReleased(rawControl?.student_released);
    if (viewerRole === 'teacher') {
      if (rawStatus === 'hidden') {
        continue;
      }
      periodControls.push({
        periodKey,
        status: isActive ? rawStatus : 'locked',
        studentReleased,
        updatedAt: rawControl?.updated_at ?? '',
      });
    } else {
      periodControls.push({
        periodKey,
        status: rawStatus,
        studentReleased,
        updatedAt: rawControl?.updated_at ?? '',
      });
    }
  }

  return {
    id: termRow.term_id ?? '',
    academicYear: termRow.academic_year ?? '',
    termNumber: termRow.term_number ?? '',
    displayLabel: termRow.display_label ?? '',
    isActive,
    createdAt: termRow.created_at ?? '',
    periodControls,
  };
}

export function buildTermDto(
  termRow: SheetRow,
  controlRows: readonly SheetRow[],
  viewerRole: AccountRole,
): AcademicTerm {
  const byTerm = indexPeriodControlsByTerm(controlRows);
  return buildTermDtoFromControlMap(
    termRow,
    byTerm.get(termRow.term_id ?? ''),
    viewerRole,
  );
}

export interface TermSnapshotOptions {
  includeControls?: boolean;
  includeStudents?: boolean;
  includeTeachers?: boolean;
  includeAssignments?: boolean;
  includeScores?: boolean;
  roomFilter?: { gradeLevel: string; room: string };
  assignmentIdFilter?: string;
}

export interface TermSnapshot {
  readonly termRow: SheetRow;
  readonly isActive: boolean;
  readonly assignmentRows: readonly SheetRow[];
  getGlobalPeriodStatus(periodKey: GradingPeriodKey): GradingPeriodStatus;
  getVisibleGlobalPeriodKeys(): GradingPeriodKey[];
  toTermDto(viewerRole: AccountRole): AcademicTerm;
  getActiveStudents(gradeLevel: string, room: string): readonly StudentRecord[];
  getActiveStudentCount(gradeLevel: string, room: string): number;
  hasRoom(gradeLevel: string, room: string): boolean;
  listRoomOptions(): RoomOption[];
  getAssignmentScoresByStudentId(
    assignmentId: string,
  ): ReadonlyMap<string, SheetRow>;
  reloadAssignmentScores(assignmentId: string): ReadonlyMap<string, SheetRow>;
  toVisiblePeriods(assignmentRow: SheetRow): VisiblePeriodInfo[];
  toAssignmentSummary(assignmentRow: SheetRow): TeachingAssignmentSummary;
  toAssignmentDetail(
    assignmentRow: SheetRow,
    viewerRole: AccountRole,
  ): TeachingAssignmentDetail;
  toAdminAssignmentRows(): AdminAssignmentRow[];
  toRoomScoreReport(
    gradeLevel: string,
    room: string,
    viewerRole: AccountRole,
    advisors?: RoomAdvisorsRecord,
  ): RoomScoreReportData;
}

export function loadTermSnapshot(
  store: SheetStore,
  termId: string,
  options: TermSnapshotOptions = {},
): TermSnapshot {
  const termRow = getTermRowOrThrow(store, termId);
  const isActive = termRow.is_active === 'true';
  const includeControls = options.includeControls ?? true;
  const roomFilterKey = options.roomFilter
    ? roomKey(options.roomFilter.gradeLevel, options.roomFilter.room)
    : null;

  const controlByKey = new Map<GradingPeriodKey, SheetRow>();
  if (includeControls) {
    for (const row of store.getRows('PeriodControls')) {
      if (row.term_id === termId && row.period_key) {
        controlByKey.set(row.period_key as GradingPeriodKey, row);
      }
    }
  }

  const teacherNameById = new Map<string, string>();
  if (options.includeTeachers) {
    for (const u of store.getRows('Users')) {
      teacherNameById.set(u.user_id ?? '', u.full_name ?? '');
    }
  }

  const activeStudentsByRoom = new Map<string, StudentRecord[]>();
  const roomOptionsByKey = new Map<string, RoomOption>();
  if (options.includeStudents) {
    for (const row of store.getRows('Students')) {
      if (row.term_id !== termId) {
        continue;
      }
      const gradeLevel = row.grade_level ?? '';
      const room = row.room ?? '';
      const key = roomKey(gradeLevel, room);
      if (roomFilterKey && key !== roomFilterKey) {
        continue;
      }

      let roomOption = roomOptionsByKey.get(key);
      if (!roomOption) {
        roomOption = { gradeLevel, room, activeStudentCount: 0 };
        roomOptionsByKey.set(key, roomOption);
      }

      if (row.status !== 'withdrawn') {
        roomOption.activeStudentCount += 1;
        let students = activeStudentsByRoom.get(key);
        if (!students) {
          students = [];
          activeStudentsByRoom.set(key, students);
        }
        students.push(toStudentRecord(row));
      }
    }

    for (const students of activeStudentsByRoom.values()) {
      students.sort(sortStudents);
    }
  }

  const assignmentRows: SheetRow[] = [];
  if (options.includeAssignments) {
    for (const row of store.getRows('TeachingAssignments')) {
      if (row.term_id !== termId) {
        continue;
      }
      if (
        options.assignmentIdFilter &&
        row.assignment_id !== options.assignmentIdFilter
      ) {
        continue;
      }
      if (
        roomFilterKey &&
        roomKey(row.grade_level ?? '', row.room ?? '') !== roomFilterKey
      ) {
        continue;
      }
      assignmentRows.push(row);
    }
  }

  const scoresByAssignment = new Map<string, Map<string, SheetRow>>();
  const indexScores = (targetAssignmentIds: ReadonlySet<string> | null) => {
    for (const sc of store.getRows('Scores')) {
      const aid = sc.assignment_id ?? '';
      if (targetAssignmentIds && !targetAssignmentIds.has(aid)) {
        continue;
      }
      let byStudent = scoresByAssignment.get(aid);
      if (!byStudent) {
        byStudent = new Map<string, SheetRow>();
        scoresByAssignment.set(aid, byStudent);
      }
      byStudent.set(sc.student_id ?? '', sc);
    }
  };

  if (options.includeScores) {
    if (options.assignmentIdFilter) {
      indexScores(new Set([options.assignmentIdFilter]));
    } else if (options.includeAssignments) {
      indexScores(new Set(assignmentRows.map((a) => a.assignment_id ?? '')));
    } else {
      indexScores(null);
    }
  }

  const getGlobalPeriodStatus = (
    periodKey: GradingPeriodKey,
  ): GradingPeriodStatus => parsePeriodStatus(controlByKey.get(periodKey)?.status);

  const getVisibleGlobalPeriodKeys = (): GradingPeriodKey[] =>
    GRADING_PERIOD_ORDER.filter(
      (periodKey) => getGlobalPeriodStatus(periodKey) !== 'hidden',
    );

  const toTermDto = (viewerRole: AccountRole): AcademicTerm =>
    buildTermDtoFromControlMap(termRow, controlByKey, viewerRole);

  const getActiveStudents = (
    gradeLevel: string,
    room: string,
  ): readonly StudentRecord[] =>
    activeStudentsByRoom.get(roomKey(gradeLevel, room)) ?? [];

  const getActiveStudentCount = (gradeLevel: string, room: string): number =>
    getActiveStudents(gradeLevel, room).length;

  const hasRoom = (gradeLevel: string, room: string): boolean =>
    roomOptionsByKey.has(roomKey(gradeLevel, room));

  const listRoomOptions = (): RoomOption[] =>
    [...roomOptionsByKey.values()].sort(
      (a, b) =>
        a.gradeLevel.localeCompare(b.gradeLevel, 'th') ||
        a.room.localeCompare(b.room, 'th', { numeric: true }),
    );

  const getAssignmentScoresByStudentId = (
    assignmentId: string,
  ): ReadonlyMap<string, SheetRow> =>
    scoresByAssignment.get(assignmentId) ?? new Map<string, SheetRow>();

  const reloadAssignmentScores = (
    assignmentId: string,
  ): ReadonlyMap<string, SheetRow> => {
    const byStudent = new Map<string, SheetRow>();
    for (const sc of store.getRows('Scores')) {
      if (sc.assignment_id === assignmentId) {
        byStudent.set(sc.student_id ?? '', sc);
      }
    }
    scoresByAssignment.set(assignmentId, byStudent);
    return byStudent;
  };

  const toVisiblePeriods = (assignmentRow: SheetRow): VisiblePeriodInfo[] => {
    const maxScores = parseMaxScores(assignmentRow);
    const overrideUnlocks = parseOverrideUnlocks(assignmentRow);
    const submissionStatuses = parseSubmissionStatuses(assignmentRow);
    const submittedAtByPeriod = parseSubmittedAtMap(assignmentRow);

    const visible: VisiblePeriodInfo[] = [];
    for (const periodKey of GRADING_PERIOD_ORDER) {
      const globalStatus = getGlobalPeriodStatus(periodKey);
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
  };

  const toAssignmentSummary = (
    assignmentRow: SheetRow,
  ): TeachingAssignmentSummary => {
    const gradeLevel = assignmentRow.grade_level ?? '';
    const room = assignmentRow.room ?? '';
    const maxScores = parseMaxScores(assignmentRow);
    const overrideUnlocks = parseOverrideUnlocks(assignmentRow);
    const submissionStatuses = parseSubmissionStatuses(assignmentRow);
    const submittedAtByPeriod = parseSubmittedAtMap(assignmentRow);

    return {
      id: assignmentRow.assignment_id ?? '',
      termId: assignmentRow.term_id ?? '',
      teacherId: assignmentRow.teacher_id ?? '',
      teacherName: teacherNameById.get(assignmentRow.teacher_id ?? '') ?? '',
      gradeLevel,
      room,
      subjectCode: assignmentRow.subject_code ?? '',
      subjectName: assignmentRow.subject_name ?? '',
      maxScores,
      overrideUnlocks,
      submissionStatuses,
      submittedAtByPeriod,
      visiblePeriods: toVisiblePeriods(assignmentRow),
      activeStudentCount: getActiveStudentCount(gradeLevel, room),
      createdAt: assignmentRow.created_at ?? '',
      updatedAt: assignmentRow.updated_at ?? '',
    };
  };

  const toAssignmentDetail = (
    assignmentRow: SheetRow,
    viewerRole: AccountRole,
  ): TeachingAssignmentDetail => {
    const gradeLevel = assignmentRow.grade_level ?? '';
    const room = assignmentRow.room ?? '';
    const summary = toAssignmentSummary(assignmentRow);
    const visibleKeys = new Set<GradingPeriodKey>(
      summary.visiblePeriods.map((p) => p.periodKey),
    );
    const activeStudents = getActiveStudents(gradeLevel, room);
    const scoreByStudentId = getAssignmentScoresByStudentId(
      assignmentRow.assignment_id ?? '',
    );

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

    return {
      assignment: summary,
      term: toTermDto(viewerRole),
      students,
    };
  };

  const toAdminAssignmentRows = (): AdminAssignmentRow[] =>
    assignmentRows.map((row) => {
      const gradeLevel = row.grade_level ?? '';
      const room = row.room ?? '';
      const activeStudents = getActiveStudents(gradeLevel, room);
      const scoreByStudentId = getAssignmentScoresByStudentId(
        row.assignment_id ?? '',
      );

      const completionByPeriod = {} as Record<
        GradingPeriodKey,
        PeriodCompletionCount
      >;
      for (const periodKey of GRADING_PERIOD_ORDER) {
        let enteredCount = 0;
        for (const student of activeStudents) {
          const scoreRow = scoreByStudentId.get(student.id);
          if (parseScoreCell(scoreRow?.[periodKey]) !== null) {
            enteredCount += 1;
          }
        }
        completionByPeriod[periodKey] = {
          enteredCount,
          totalActiveCount: activeStudents.length,
        };
      }

      return {
        assignment: toAssignmentSummary(row),
        completionByPeriod,
      };
    });

  const toRoomScoreReport = (
    gradeLevel: string,
    room: string,
    viewerRole: AccountRole,
    advisors: RoomAdvisorsRecord = {
      advisor1TeacherId: '',
      advisor1Name: '',
      advisor2TeacherId: '',
      advisor2Name: '',
    },
  ): RoomScoreReportData => {
    const visiblePeriodKeys = getVisibleGlobalPeriodKeys();
    const activeStudents = getActiveStudents(gradeLevel, room);
    const students: RoomScoreReportStudent[] = activeStudents.map((s) => ({
      studentId: s.id,
      studentCode: s.studentCode,
      fullName: s.fullName,
      seatNumber: s.seatNumber,
    }));

    const matchingAssignments = assignmentRows
      .filter((a) => a.grade_level === gradeLevel && a.room === room)
      .sort(compareAssignmentRows);

    const assignments: RoomScoreReportAssignment[] = matchingAssignments.map(
      (row) => {
        const assignmentId = row.assignment_id ?? '';
        const scoreByStudentId = getAssignmentScoresByStudentId(assignmentId);
        const scoresByStudentId: Record<
          string,
          Partial<ScoreValuesByPeriod>
        > = {};

        for (const student of students) {
          const rawScore = scoreByStudentId.get(student.studentId);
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

    return {
      term: toTermDto(viewerRole),
      gradeLevel,
      room,
      visiblePeriodKeys,
      students,
      assignments,
      advisors,
    };
  };

  return {
    termRow,
    isActive,
    assignmentRows,
    getGlobalPeriodStatus,
    getVisibleGlobalPeriodKeys,
    toTermDto,
    getActiveStudents,
    getActiveStudentCount,
    hasRoom,
    listRoomOptions,
    getAssignmentScoresByStudentId,
    reloadAssignmentScores,
    toVisiblePeriods,
    toAssignmentSummary,
    toAssignmentDetail,
    toAdminAssignmentRows,
    toRoomScoreReport,
  };
}
