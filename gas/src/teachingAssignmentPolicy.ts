import {
  ApiError,
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  normalizeSubjectCode,
  type AssignmentStudentScope,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type OverrideUnlocksByPeriod,
  type RoomTarget,
  type ScoreCellUpdate,
  type ScoreValuesByPeriod,
  type StudentScoreRow,
  type SubmissionStatus,
  type SubmissionStatusByPeriod,
  type SubmittedAtByPeriod,
  type VisiblePeriodInfo,
} from '@shared/index.js';
import type { SheetRow } from './sheetStore.js';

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

export function parseScoreValuesByPeriod(
  rawScore: SheetRow | undefined,
): ScoreValuesByPeriod {
  return {
    pre_midterm: parseScoreCell(rawScore?.pre_midterm),
    midterm: parseScoreCell(rawScore?.midterm),
    post_midterm: parseScoreCell(rawScore?.post_midterm),
    final: parseScoreCell(rawScore?.final),
  };
}

export function parseEnrolledStudentIds(row: SheetRow): string[] | null {
  const raw = (row.enrolled_student_ids_json ?? '').trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') {
        continue;
      }
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        unique.push(trimmed);
      }
    }
    return unique;
  } catch {
    return null;
  }
}

export function isStudentEnrolledInAssignment(
  enrolledStudentIds: readonly string[] | null,
  studentId: string,
): boolean {
  if (enrolledStudentIds === null) {
    return true;
  }
  return enrolledStudentIds.includes(studentId);
}

export function filterEnrolledStudents<T extends { id: string }>(
  roomStudents: readonly T[],
  enrolledStudentIds: readonly string[] | null,
): T[] {
  if (enrolledStudentIds === null) {
    return [...roomStudents];
  }
  const enrolledSet = new Set(enrolledStudentIds);
  return roomStudents.filter((student) => enrolledSet.has(student.id));
}

export interface ParsedTeachingAssignmentFields {
  maxScores: MaxScoresByPeriod;
  overrideUnlocks: OverrideUnlocksByPeriod;
  submissionStatuses: SubmissionStatusByPeriod;
  submittedAtByPeriod: SubmittedAtByPeriod;
  enrolledStudentIds: string[] | null;
  studentScope: AssignmentStudentScope;
}

export function parseTeachingAssignmentFields(
  row: SheetRow,
): ParsedTeachingAssignmentFields {
  const enrolledStudentIds = parseEnrolledStudentIds(row);
  return {
    maxScores: parseMaxScores(row),
    overrideUnlocks: parseOverrideUnlocks(row),
    submissionStatuses: parseSubmissionStatuses(row),
    submittedAtByPeriod: parseSubmittedAtMap(row),
    enrolledStudentIds,
    studentScope:
      enrolledStudentIds === null ? 'whole_room' : 'selected_students',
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
  fields: ParsedTeachingAssignmentFields,
  termIsActive: boolean,
  getGlobalPeriodStatus: (periodKey: GradingPeriodKey) => GradingPeriodStatus,
): VisiblePeriodInfo[] {
  const visible: VisiblePeriodInfo[] = [];
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const globalStatus = getGlobalPeriodStatus(periodKey);
    const effective = resolveEffectivePeriodStatus(
      termIsActive,
      globalStatus,
      Boolean(fields.overrideUnlocks[periodKey]),
    );
    if (effective === 'hidden') {
      continue;
    }
    visible.push({
      periodKey,
      status: effective,
      maxScore: fields.maxScores[periodKey],
      submissionStatus: fields.submissionStatuses[periodKey],
      submittedAt: fields.submittedAtByPeriod[periodKey],
    });
  }
  return visible;
}

const INITIAL_SUBMISSION_STATUSES_JSON = JSON.stringify({
  pre_midterm: 'not_started',
  midterm: 'not_started',
  post_midterm: 'not_started',
  final: 'not_started',
} satisfies SubmissionStatusByPeriod);

export function buildInitialAssignmentRow(params: {
  assignmentId: string;
  termId: string;
  teacherId: string;
  gradeLevel: string;
  room: string;
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
  enrolledStudentIds?: readonly string[] | null;
  nowIso: string;
}): SheetRow {
  return {
    assignment_id: params.assignmentId,
    term_id: params.termId,
    teacher_id: params.teacherId,
    grade_level: params.gradeLevel,
    room: params.room,
    subject_code: params.subjectCode,
    subject_name: params.subjectName,
    max_pre_midterm: String(params.maxScores.pre_midterm),
    max_midterm: String(params.maxScores.midterm),
    max_post_midterm: String(params.maxScores.post_midterm),
    max_final: String(params.maxScores.final),
    override_unlock_json: '{}',
    submission_status_json: INITIAL_SUBMISSION_STATUSES_JSON,
    submitted_at_json: '{}',
    enrolled_student_ids_json:
      params.enrolledStudentIds && params.enrolledStudentIds.length > 0
        ? JSON.stringify(params.enrolledStudentIds)
        : '',
    created_at: params.nowIso,
    updated_at: params.nowIso,
  };
}

export function patchAssignmentMetadata(
  row: SheetRow,
  patch: {
    subjectCode: string;
    subjectName: string;
    maxScores: MaxScoresByPeriod;
    nowIso: string;
  },
): SheetRow {
  return {
    ...row,
    subject_code: patch.subjectCode,
    subject_name: patch.subjectName,
    max_pre_midterm: String(patch.maxScores.pre_midterm),
    max_midterm: String(patch.maxScores.midterm),
    max_post_midterm: String(patch.maxScores.post_midterm),
    max_final: String(patch.maxScores.final),
    updated_at: patch.nowIso,
  };
}

export function patchOverrideUnlock(
  row: SheetRow,
  periodKey: GradingPeriodKey,
  unlocked: boolean,
  nowIso: string,
): SheetRow {
  const overrides = parseOverrideUnlocks(row);
  if (unlocked) {
    overrides[periodKey] = true;
  } else {
    delete overrides[periodKey];
  }
  return {
    ...row,
    override_unlock_json: JSON.stringify(overrides),
    updated_at: nowIso,
  };
}

export function clearOverrideUnlockIfPresent(
  row: SheetRow,
  periodKey: GradingPeriodKey,
  nowIso: string,
): SheetRow | null {
  const overrides = parseOverrideUnlocks(row);
  if (!overrides[periodKey]) {
    return null;
  }
  delete overrides[periodKey];
  return {
    ...row,
    override_unlock_json: JSON.stringify(overrides),
    updated_at: nowIso,
  };
}

export function patchSubmissionStatus(
  row: SheetRow,
  submissionStatuses: SubmissionStatusByPeriod,
  submittedAtByPeriod: SubmittedAtByPeriod,
  nowIso: string,
): SheetRow {
  return {
    ...row,
    submission_status_json: JSON.stringify(submissionStatuses),
    submitted_at_json: JSON.stringify(submittedAtByPeriod),
    updated_at: nowIso,
  };
}

export function patchAssignmentEnrolledStudents(
  row: SheetRow,
  enrolledStudentIds: readonly string[] | null,
  submissionStatuses: SubmissionStatusByPeriod,
  submittedAtByPeriod: SubmittedAtByPeriod,
  nowIso: string,
): SheetRow {
  return {
    ...row,
    enrolled_student_ids_json:
      enrolledStudentIds === null ? '' : JSON.stringify(enrolledStudentIds),
    submission_status_json: JSON.stringify(submissionStatuses),
    submitted_at_json: JSON.stringify(submittedAtByPeriod),
    updated_at: nowIso,
  };
}

export function validateEnrolledStudentIdsSelection(params: {
  studentScope: AssignmentStudentScope;
  enrolledStudentIds?: readonly string[] | null;
  activeRoomStudentIds: ReadonlySet<string>;
}): string[] | null {
  if (params.studentScope === 'whole_room') {
    return null;
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const rawId of params.enrolledStudentIds ?? []) {
    const trimmed = rawId.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    if (!params.activeRoomStudentIds.has(trimmed)) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'พบนักเรียนที่ไม่ได้อยู่ในห้องเรียนนี้หรือพ้นสภาพแล้ว',
      );
    }
    seen.add(trimmed);
    unique.push(trimmed);
  }
  if (unique.length === 0) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'กรุณาเลือกนักเรียนอย่างน้อย 1 คนในโหมดเลือกนักเรียนเฉพาะกลุ่ม',
    );
  }
  return unique;
}

export function planUpdateAssignmentStudents(params: {
  isTermActive: boolean;
  assignmentRow: SheetRow;
  studentScope: AssignmentStudentScope;
  enrolledStudentIds?: readonly string[];
  activeRoomStudentIds: readonly string[];
  visiblePeriods: readonly VisiblePeriodInfo[];
  scoreByStudentId: ReadonlyMap<string, SheetRow>;
}): {
  normalizedEnrolledIds: string[] | null;
  submissionStatuses: SubmissionStatusByPeriod;
  submittedAtByPeriod: SubmittedAtByPeriod;
  revertedPeriods: GradingPeriodKey[];
} {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถแก้ไขรายชื่อนักเรียนในภาคเรียนเก่าได้',
    );
  }

  const normalizedEnrolledIds = validateEnrolledStudentIdsSelection({
    studentScope: params.studentScope,
    enrolledStudentIds: params.enrolledStudentIds,
    activeRoomStudentIds: new Set(params.activeRoomStudentIds),
  });

  const nextEnrolledActiveIds =
    normalizedEnrolledIds === null
      ? params.activeRoomStudentIds
      : params.activeRoomStudentIds.filter((id) =>
          normalizedEnrolledIds.includes(id),
        );

  const submissionStatuses = parseSubmissionStatuses(params.assignmentRow);
  const submittedAtByPeriod = parseSubmittedAtMap(params.assignmentRow);
  const revertedPeriods: GradingPeriodKey[] = [];

  for (const periodInfo of params.visiblePeriods) {
    if (periodInfo.status !== 'open') {
      continue;
    }
    const pk = periodInfo.periodKey;
    if (submissionStatuses[pk] !== 'submitted') {
      continue;
    }
    const hasMissingScore =
      nextEnrolledActiveIds.length === 0 ||
      nextEnrolledActiveIds.some(
        (studentId) =>
          parseScoreCell(params.scoreByStudentId.get(studentId)?.[pk]) === null,
      );
    if (!hasMissingScore) {
      continue;
    }
    const hasAnyScore = nextEnrolledActiveIds.some(
      (studentId) =>
        parseScoreCell(params.scoreByStudentId.get(studentId)?.[pk]) !== null,
    );
    submissionStatuses[pk] = hasAnyScore ? 'draft' : 'not_started';
    delete submittedAtByPeriod[pk];
    revertedPeriods.push(pk);
  }

  return {
    normalizedEnrolledIds,
    submissionStatuses,
    submittedAtByPeriod,
    revertedPeriods,
  };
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

export function validateCreateAssignmentsPlan(params: {
  isTermActive: boolean;
  subjectCode: string;
  subjectName: string;
  rooms: readonly RoomTarget[];
  maxScores: MaxScoresByPeriod;
  teacherId: string;
  hasRoom: (gradeLevel: string, room: string) => boolean;
  existingAssignments: readonly SheetRow[];
}): {
  subjectCode: string;
  subjectName: string;
  normalizedRooms: RoomTarget[];
} {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'สามารถสร้างรายวิชาที่สอนได้เฉพาะในภาคเรียนปัจจุบันเท่านั้น',
    );
  }

  const subjectCode = params.subjectCode.trim();
  const subjectName = params.subjectName.trim();
  if (!subjectCode || !subjectName) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'กรุณากรอกระดับชั้น ห้อง รหัสวิชา และชื่อวิชาให้ครบถ้วน',
    );
  }
  if (params.rooms.length === 0) {
    throw new ApiError('VALIDATION_ERROR', 'กรุณาเลือกอย่างน้อย 1 ห้องเรียน');
  }

  const normalizedRooms = params.rooms.map((target) => ({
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
    if (!params.hasRoom(gradeLevel, room)) {
      throw new ApiError(
        'VALIDATION_ERROR',
        `ไม่พบห้อง ${gradeLevel}/${room} ในทะเบียนนักเรียนกลางของภาคเรียนนี้`,
      );
    }
  }

  validateMaxScoresSum(params.maxScores);

  const normalizedCode = normalizeSubjectCode(subjectCode);
  const existingTeacherRoomCodes = new Set(
    params.existingAssignments
      .filter((a) => a.teacher_id === params.teacherId)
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

  return { subjectCode, subjectName, normalizedRooms };
}

export function validateUpdateAssignmentPlan(params: {
  isTermActive: boolean;
  assignmentRow: SheetRow;
  teacherId: string;
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
  roomAssignments: readonly SheetRow[];
  getGlobalPeriodStatus: (periodKey: GradingPeriodKey) => GradingPeriodStatus;
  getExistingScoreRows: () => readonly SheetRow[];
}): { subjectCode: string; subjectName: string } {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถแก้ไขรายวิชาในภาคเรียนเก่าได้',
    );
  }

  const subjectCode = params.subjectCode.trim();
  const subjectName = params.subjectName.trim();
  if (!subjectCode || !subjectName) {
    throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกรหัสวิชาและชื่อวิชา');
  }

  const assignmentId = params.assignmentRow.assignment_id ?? '';
  const normalizedCode = normalizeSubjectCode(subjectCode);
  const duplicateInRoom = params.roomAssignments.some(
    (a) =>
      a.assignment_id !== assignmentId &&
      a.teacher_id === params.teacherId &&
      normalizeSubjectCode(a.subject_code ?? '') === normalizedCode,
  );
  if (duplicateInRoom) {
    throw new ApiError(
      'CONFLICT',
      `คุณมีรายวิชา ${subjectCode} ในห้อง ${params.assignmentRow.grade_level}/${params.assignmentRow.room} ของภาคเรียนนี้อยู่แล้ว`,
    );
  }

  validateMaxScoresSum(params.maxScores);

  const oldMax = parseMaxScores(params.assignmentRow);
  const overrideUnlocks = parseOverrideUnlocks(params.assignmentRow);
  let scoreRows: readonly SheetRow[] | null = null;

  for (const periodKey of GRADING_PERIOD_ORDER) {
    const newMax = params.maxScores[periodKey];
    if (newMax === oldMax[periodKey]) {
      continue;
    }

    const globalStatus = params.getGlobalPeriodStatus(periodKey);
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

    if (scoreRows === null) {
      scoreRows = params.getExistingScoreRows();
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

  return { subjectCode, subjectName };
}

export function assertCanDeleteAssignment(params: {
  isTermActive: boolean;
  assignmentRow: SheetRow;
  existingScoreRows: readonly SheetRow[];
}): void {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถลบรายวิชาในภาคเรียนเก่าได้',
    );
  }

  const statuses = parseSubmissionStatuses(params.assignmentRow);
  if (GRADING_PERIOD_ORDER.some((pk) => statuses[pk] === 'submitted')) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถลบรายวิชาที่ยืนยันส่งคะแนนไปแล้วได้',
    );
  }

  const hasAnyNumericScore = params.existingScoreRows.some((row) =>
    GRADING_PERIOD_ORDER.some((pk) => parseScoreCell(row[pk]) !== null),
  );
  if (hasAnyNumericScore) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถลบรายวิชาที่มีการบันทึกคะแนนแล้วได้',
    );
  }
}

export function planScoreBatchUpdates(params: {
  isTermActive: boolean;
  assignmentRow: SheetRow;
  visiblePeriods: readonly VisiblePeriodInfo[];
  activeStudentIds: ReadonlySet<string>;
  updates: readonly ScoreCellUpdate[];
}): {
  touchedPeriods: Set<GradingPeriodKey>;
  updatesByStudent: Map<string, Partial<Record<GradingPeriodKey, string>>>;
} {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถแก้ไขคะแนนในภาคเรียนเก่าได้',
    );
  }

  const maxScores = parseMaxScores(params.assignmentRow);
  const openPeriods = new Set<GradingPeriodKey>(
    params.visiblePeriods
      .filter((p) => p.status === 'open')
      .map((p) => p.periodKey),
  );

  const touchedPeriods = new Set<GradingPeriodKey>();
  const updatesByStudent = new Map<
    string,
    Partial<Record<GradingPeriodKey, string>>
  >();

  for (const update of params.updates) {
    if (!GRADING_PERIOD_ORDER.includes(update.periodKey)) {
      throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
    }
    if (!openPeriods.has(update.periodKey)) {
      throw new ApiError(
        'VALIDATION_ERROR',
        `ช่วงคะแนน ${GRADING_PERIOD_LABELS[update.periodKey]} ไม่ได้เปิดให้กรอกคะแนน`,
      );
    }
    if (!params.activeStudentIds.has(update.studentId)) {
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

  return { touchedPeriods, updatesByStudent };
}

export function computeSubmissionAfterScoreEdit(params: {
  assignmentRow: SheetRow;
  touchedPeriods: ReadonlySet<GradingPeriodKey>;
  activeStudentIds: readonly string[];
  scoreByStudentId: ReadonlyMap<string, SheetRow>;
}): {
  submissionStatuses: SubmissionStatusByPeriod;
  submittedAtByPeriod: SubmittedAtByPeriod;
} {
  const submissionStatuses = parseSubmissionStatuses(params.assignmentRow);
  const submittedAtByPeriod = parseSubmittedAtMap(params.assignmentRow);
  for (const periodKey of params.touchedPeriods) {
    const hasAnyScore = params.activeStudentIds.some(
      (studentId) =>
        parseScoreCell(params.scoreByStudentId.get(studentId)?.[periodKey]) !==
        null,
    );
    submissionStatuses[periodKey] = hasAnyScore ? 'draft' : 'not_started';
    delete submittedAtByPeriod[periodKey];
  }
  return { submissionStatuses, submittedAtByPeriod };
}

export function planSubmitGradingPeriod(params: {
  isTermActive: boolean;
  assignmentRow: SheetRow;
  visiblePeriods: readonly VisiblePeriodInfo[];
  students: readonly Pick<StudentScoreRow, 'scores'>[];
  periodKey: GradingPeriodKey;
  nowIso: string;
}): {
  submissionStatuses: SubmissionStatusByPeriod;
  submittedAtByPeriod: SubmittedAtByPeriod;
} {
  if (!params.isTermActive) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ไม่สามารถยืนยันส่งคะแนนในภาคเรียนเก่าได้',
    );
  }

  const periodInfo = params.visiblePeriods.find(
    (p) => p.periodKey === params.periodKey,
  );
  if (!periodInfo || periodInfo.status !== 'open') {
    throw new ApiError(
      'VALIDATION_ERROR',
      `ช่วงคะแนน ${GRADING_PERIOD_LABELS[params.periodKey]} ไม่ได้เปิดให้ส่งคะแนน`,
    );
  }

  if (params.students.length === 0) {
    throw new ApiError('VALIDATION_ERROR', 'ไม่พบนักเรียนสำหรับส่งคะแนน');
  }

  const missingCount = params.students.filter(
    (s) =>
      s.scores[params.periodKey] === null ||
      s.scores[params.periodKey] === undefined,
  ).length;
  if (missingCount > 0) {
    throw new ApiError(
      'VALIDATION_ERROR',
      `ยังกรอกคะแนนไม่ครบทุกคน (เหลือ ${missingCount} คน) จึงยังไม่สามารถยืนยันส่งได้`,
    );
  }

  const submissionStatuses = parseSubmissionStatuses(params.assignmentRow);
  submissionStatuses[params.periodKey] = 'submitted';
  const submittedAtByPeriod = parseSubmittedAtMap(params.assignmentRow);
  submittedAtByPeriod[params.periodKey] = params.nowIso;

  return { submissionStatuses, submittedAtByPeriod };
}
