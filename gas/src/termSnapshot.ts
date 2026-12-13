import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type AdminAssignmentRow,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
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
  type SubmissionStatusByPeriod,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
  type VisiblePeriodInfo,
} from '@shared/index.js';
import type { SheetRow, SheetStore } from './sheetStore.js';
import {
  buildVisiblePeriods,
  filterEnrolledStudents,
  isStudentEnrolledInAssignment,
  parseEnrolledStudentIds,
  parseMaxScores,
  parsePeriodStatus,
  parseScoreCell,
  parseScoreValuesByPeriod,
  parseStudentReleased,
  parseSubmissionStatuses,
  parseTeachingAssignmentFields,
  roomKey,
} from './teachingAssignmentPolicy.js';

export {
  filterEnrolledStudents,
  isStudentEnrolledInAssignment,
  parseEnrolledStudentIds,
  parseMaxScores,
  parseOverrideUnlocks,
  parsePeriodStatus,
  parseScoreCell,
  parseScoreValuesByPeriod,
  parseStudentReleased,
  parseSubmissionStatuses,
  parseSubmittedAtMap,
  resolveEffectivePeriodStatus,
  roomKey,
} from './teachingAssignmentPolicy.js';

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

export interface RoomAssignmentWithScores {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  maxScores: MaxScoresByPeriod;
  submissionStatuses: SubmissionStatusByPeriod;
  enrolledStudentIds: string[] | null;
  scoresByStudentId: ReadonlyMap<string, ScoreValuesByPeriod>;
}

export function joinRoomAssignmentsWithScores(
  matchingAssignments: readonly SheetRow[],
  getTeacherName: (teacherId: string) => string,
  getScoresByStudentId: (assignmentId: string) => ReadonlyMap<string, SheetRow>,
): RoomAssignmentWithScores[] {
  return [...matchingAssignments].sort(compareAssignmentRows).map((row) => {
    const assignmentId = row.assignment_id ?? '';
    const rawScores = getScoresByStudentId(assignmentId);
    const scoresByStudentId = new Map<string, ScoreValuesByPeriod>();
    for (const [studentId, scoreRow] of rawScores.entries()) {
      if (!studentId) {
        continue;
      }
      const parsed = parseScoreValuesByPeriod(scoreRow);
      if (GRADING_PERIOD_ORDER.every((pk) => parsed[pk] === null)) {
        continue;
      }
      scoresByStudentId.set(studentId, parsed);
    }
    return {
      assignmentId,
      subjectCode: row.subject_code ?? '',
      subjectName: row.subject_name ?? '',
      teacherName: getTeacherName(row.teacher_id ?? ''),
      maxScores: parseMaxScores(row),
      submissionStatuses: parseSubmissionStatuses(row),
      enrolledStudentIds: parseEnrolledStudentIds(row),
      scoresByStudentId,
    };
  });
}

export function loadRoomAssignmentsWithScores(
  store: SheetStore,
  termId: string,
  gradeLevel: string,
  room: string,
): RoomAssignmentWithScores[] {
  const matchingAssignments = store
    .getRows('TeachingAssignments')
    .filter(
      (row) =>
        row.term_id === termId &&
        row.grade_level === gradeLevel &&
        row.room === room,
    );
  if (matchingAssignments.length === 0) {
    return [];
  }

  const teacherNameById = new Map<string, string>();
  for (const teacherRow of store.getRows('Users')) {
    teacherNameById.set(teacherRow.user_id ?? '', teacherRow.full_name ?? '');
  }

  const assignmentIds = new Set(
    matchingAssignments.map((row) => row.assignment_id ?? ''),
  );
  const scoresByAssignment = new Map<string, Map<string, SheetRow>>();
  for (const scoreRow of store.getRows('Scores')) {
    const assignmentId = scoreRow.assignment_id ?? '';
    const studentId = scoreRow.student_id ?? '';
    if (!studentId || !assignmentIds.has(assignmentId)) {
      continue;
    }
    let byStudent = scoresByAssignment.get(assignmentId);
    if (!byStudent) {
      byStudent = new Map<string, SheetRow>();
      scoresByAssignment.set(assignmentId, byStudent);
    }
    byStudent.set(studentId, scoreRow);
  }

  return joinRoomAssignmentsWithScores(
    matchingAssignments,
    (teacherId) => teacherNameById.get(teacherId) ?? '',
    (assignmentId) =>
      scoresByAssignment.get(assignmentId) ?? new Map<string, SheetRow>(),
  );
}

export function getTermRowOrThrow(store: SheetStore, termId: string): SheetRow {
  const row = store.getRows('Terms').find((t) => t.term_id === termId);
  if (!row) {
    throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
  }
  return row;
}

export function getAssignmentRowOrThrow(
  store: SheetStore,
  assignmentId: string,
): SheetRow {
  const row = store
    .getRows('TeachingAssignments')
    .find((a) => a.assignment_id === assignmentId);
  if (!row) {
    throw new ApiError('NOT_FOUND', 'ไม่พบรายวิชาที่สอน');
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

export interface TermSnapshotScope {
  room?: { gradeLevel: string; room: string };
  assignmentId?: string;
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
  getEnrolledStudents(assignmentRow: SheetRow): readonly StudentRecord[];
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
  scope: TermSnapshotScope = {},
): TermSnapshot {
  const termRow = getTermRowOrThrow(store, termId);
  const isActive = termRow.is_active === 'true';
  const roomFilterKey = scope.room
    ? roomKey(scope.room.gradeLevel, scope.room.room)
    : null;

  let controlByKeyCache: Map<GradingPeriodKey, SheetRow> | null = null;
  const ensureControls = (): Map<GradingPeriodKey, SheetRow> => {
    if (controlByKeyCache) {
      return controlByKeyCache;
    }
    controlByKeyCache = new Map<GradingPeriodKey, SheetRow>();
    for (const row of store.getRows('PeriodControls')) {
      if (row.term_id === termId && row.period_key) {
        controlByKeyCache.set(row.period_key as GradingPeriodKey, row);
      }
    }
    return controlByKeyCache;
  };

  let teacherNameByIdCache: Map<string, string> | null = null;
  const ensureTeachers = (): Map<string, string> => {
    if (teacherNameByIdCache) {
      return teacherNameByIdCache;
    }
    teacherNameByIdCache = new Map<string, string>();
    for (const u of store.getRows('Users')) {
      teacherNameByIdCache.set(u.user_id ?? '', u.full_name ?? '');
    }
    return teacherNameByIdCache;
  };

  let studentsStateCache: {
    activeByRoom: Map<string, StudentRecord[]>;
    roomOptionsByKey: Map<string, RoomOption>;
  } | null = null;
  const ensureStudents = () => {
    if (studentsStateCache) {
      return studentsStateCache;
    }
    const activeByRoom = new Map<string, StudentRecord[]>();
    const roomOptionsByKey = new Map<string, RoomOption>();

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
        let students = activeByRoom.get(key);
        if (!students) {
          students = [];
          activeByRoom.set(key, students);
        }
        students.push(toStudentRecord(row));
      }
    }

    for (const students of activeByRoom.values()) {
      students.sort(sortStudents);
    }

    studentsStateCache = { activeByRoom, roomOptionsByKey };
    return studentsStateCache;
  };

  let assignmentRowsCache: SheetRow[] | null = null;
  const ensureAssignments = (): SheetRow[] => {
    if (assignmentRowsCache) {
      return assignmentRowsCache;
    }
    assignmentRowsCache = [];
    for (const row of store.getRows('TeachingAssignments')) {
      if (row.term_id !== termId) {
        continue;
      }
      if (scope.assignmentId && row.assignment_id !== scope.assignmentId) {
        continue;
      }
      if (
        roomFilterKey &&
        roomKey(row.grade_level ?? '', row.room ?? '') !== roomFilterKey
      ) {
        continue;
      }
      assignmentRowsCache.push(row);
    }
    return assignmentRowsCache;
  };

  let scoresLoaded = false;
  const scoresByAssignment = new Map<string, Map<string, SheetRow>>();
  const ensureScores = () => {
    if (scoresLoaded) {
      return;
    }
    scoresLoaded = true;
    const targetIds = scope.assignmentId
      ? new Set([scope.assignmentId])
      : new Set(ensureAssignments().map((a) => a.assignment_id ?? ''));
    if (targetIds.size === 0) {
      return;
    }
    for (const sc of store.getRows('Scores')) {
      const aid = sc.assignment_id ?? '';
      if (!targetIds.has(aid)) {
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

  const getGlobalPeriodStatus = (
    periodKey: GradingPeriodKey,
  ): GradingPeriodStatus =>
    parsePeriodStatus(ensureControls().get(periodKey)?.status);

  const getVisibleGlobalPeriodKeys = (): GradingPeriodKey[] =>
    GRADING_PERIOD_ORDER.filter(
      (periodKey) => getGlobalPeriodStatus(periodKey) !== 'hidden',
    );

  const toTermDto = (viewerRole: AccountRole): AcademicTerm =>
    buildTermDtoFromControlMap(termRow, ensureControls(), viewerRole);

  const getActiveStudents = (
    gradeLevel: string,
    room: string,
  ): readonly StudentRecord[] =>
    ensureStudents().activeByRoom.get(roomKey(gradeLevel, room)) ?? [];

  const getActiveStudentCount = (gradeLevel: string, room: string): number =>
    getActiveStudents(gradeLevel, room).length;

  const getEnrolledStudents = (
    assignmentRow: SheetRow,
  ): readonly StudentRecord[] => {
    const roomStudents = getActiveStudents(
      assignmentRow.grade_level ?? '',
      assignmentRow.room ?? '',
    );
    return filterEnrolledStudents(
      roomStudents,
      parseEnrolledStudentIds(assignmentRow),
    );
  };

  const hasRoom = (gradeLevel: string, room: string): boolean =>
    ensureStudents().roomOptionsByKey.has(roomKey(gradeLevel, room));

  const listRoomOptions = (): RoomOption[] =>
    [...ensureStudents().roomOptionsByKey.values()].sort(
      (a, b) =>
        a.gradeLevel.localeCompare(b.gradeLevel, 'th') ||
        a.room.localeCompare(b.room, 'th', { numeric: true }),
    );

  const getAssignmentScoresByStudentId = (
    assignmentId: string,
  ): ReadonlyMap<string, SheetRow> => {
    if (!scoresLoaded && scoresByAssignment.has(assignmentId)) {
      return scoresByAssignment.get(assignmentId)!;
    }
    ensureScores();
    return scoresByAssignment.get(assignmentId) ?? new Map<string, SheetRow>();
  };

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
    if (scope.assignmentId === assignmentId) {
      scoresLoaded = true;
    }
    return byStudent;
  };

  const toVisiblePeriods = (assignmentRow: SheetRow): VisiblePeriodInfo[] =>
    buildVisiblePeriods(
      parseTeachingAssignmentFields(assignmentRow),
      isActive,
      getGlobalPeriodStatus,
    );

  const toAssignmentSummary = (
    assignmentRow: SheetRow,
  ): TeachingAssignmentSummary => {
    const gradeLevel = assignmentRow.grade_level ?? '';
    const room = assignmentRow.room ?? '';
    const fields = parseTeachingAssignmentFields(assignmentRow);
    const roomStudents = getActiveStudents(gradeLevel, room);
    const enrolledStudents = filterEnrolledStudents(
      roomStudents,
      fields.enrolledStudentIds,
    );

    return {
      id: assignmentRow.assignment_id ?? '',
      termId: assignmentRow.term_id ?? '',
      teacherId: assignmentRow.teacher_id ?? '',
      teacherName: ensureTeachers().get(assignmentRow.teacher_id ?? '') ?? '',
      gradeLevel,
      room,
      subjectCode: assignmentRow.subject_code ?? '',
      subjectName: assignmentRow.subject_name ?? '',
      maxScores: fields.maxScores,
      overrideUnlocks: fields.overrideUnlocks,
      submissionStatuses: fields.submissionStatuses,
      submittedAtByPeriod: fields.submittedAtByPeriod,
      visiblePeriods: buildVisiblePeriods(
        fields,
        isActive,
        getGlobalPeriodStatus,
      ),
      studentScope: fields.studentScope,
      enrolledStudentIds: fields.enrolledStudentIds,
      roomActiveStudentCount: roomStudents.length,
      activeStudentCount: enrolledStudents.length,
      createdAt: assignmentRow.created_at ?? '',
      updatedAt: assignmentRow.updated_at ?? '',
    };
  };

  const toAssignmentDetail = (
    assignmentRow: SheetRow,
    viewerRole: AccountRole,
  ): TeachingAssignmentDetail => {
    const summary = toAssignmentSummary(assignmentRow);
    const visibleKeys = new Set<GradingPeriodKey>(
      summary.visiblePeriods.map((p) => p.periodKey),
    );
    const enrolledStudents = getEnrolledStudents(assignmentRow);
    const scoreByStudentId = getAssignmentScoresByStudentId(
      assignmentRow.assignment_id ?? '',
    );

    const students: StudentScoreRow[] = enrolledStudents.map((student) => {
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
    ensureAssignments().map((row) => {
      const enrolledStudents = getEnrolledStudents(row);
      const scoreByStudentId = getAssignmentScoresByStudentId(
        row.assignment_id ?? '',
      );

      const completionByPeriod = {} as Record<
        GradingPeriodKey,
        PeriodCompletionCount
      >;
      for (const periodKey of GRADING_PERIOD_ORDER) {
        let enteredCount = 0;
        for (const student of enrolledStudents) {
          const scoreRow = scoreByStudentId.get(student.id);
          if (parseScoreCell(scoreRow?.[periodKey]) !== null) {
            enteredCount += 1;
          }
        }
        completionByPeriod[periodKey] = {
          enteredCount,
          totalActiveCount: enrolledStudents.length,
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

    const matchingAssignments = ensureAssignments().filter(
      (a) => a.grade_level === gradeLevel && a.room === room,
    );
    const teacherNames = ensureTeachers();

    const assignments: RoomScoreReportAssignment[] =
      joinRoomAssignmentsWithScores(
        matchingAssignments,
        (teacherId) => teacherNames.get(teacherId) ?? '',
        getAssignmentScoresByStudentId,
      ).map((entry) => {
        const scoresByStudentId: Record<
          string,
          Partial<ScoreValuesByPeriod>
        > = {};

        for (const student of students) {
          if (
            !isStudentEnrolledInAssignment(
              entry.enrolledStudentIds,
              student.studentId,
            )
          ) {
            continue;
          }
          const parsedScores = entry.scoresByStudentId.get(student.studentId);
          const scores: Partial<ScoreValuesByPeriod> = {};
          for (const key of visiblePeriodKeys) {
            scores[key] = parsedScores?.[key] ?? null;
          }
          scoresByStudentId[student.studentId] = scores;
        }

        return {
          assignmentId: entry.assignmentId,
          subjectCode: entry.subjectCode,
          subjectName: entry.subjectName,
          teacherName: entry.teacherName,
          maxScores: entry.maxScores,
          submissionStatuses: entry.submissionStatuses,
          enrolledStudentIds: entry.enrolledStudentIds,
          scoresByStudentId,
        };
      });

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
    get assignmentRows(): readonly SheetRow[] {
      return ensureAssignments();
    },
    getGlobalPeriodStatus,
    getVisibleGlobalPeriodKeys,
    toTermDto,
    getActiveStudents,
    getActiveStudentCount,
    getEnrolledStudents,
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
