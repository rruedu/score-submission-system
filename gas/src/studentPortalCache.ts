import {
  GRADING_PERIOD_ORDER,
  type GradingPeriodKey,
  type SubmissionStatus,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
import type { SheetRow } from './sheetStore.js';
import {
  compareAssignmentRows,
  indexPeriodControlsByTerm,
  parseMaxScores,
  parseScoreCell,
  parseStudentReleased,
  parseSubmissionStatuses,
} from './termSnapshot.js';

export const STUDENT_PORTAL_CACHE_TTL_SECONDS = 300;

const TERMS_CACHE_KEY = 'sp:terms';
const STUDENT_ROSTER_BUCKET_PREFIX = 'sp:stu:b';
const STUDENT_ROSTER_BUCKET_COUNT = 32;
const STUDENT_ACCOUNT_BUCKET_PREFIX = 'sp:acc:b';
const STUDENT_ACCOUNT_BUCKET_COUNT = 8;
const ROOM_SCORES_CACHE_PREFIX = 'sp:room:';

// GAS ScriptCache caps each value at 100 KB (102,400 bytes); stay safely below.
const MAX_CACHE_ENTRY_BYTES = 95_000;

export interface CachedStudentTermEntry {
  termId: string;
  academicYear: string;
  termNumber: string;
  displayLabel: string;
  isActive: boolean;
  releasedPeriodKeys: GradingPeriodKey[];
}

export interface CachedStudentTermsSnapshot {
  terms: CachedStudentTermEntry[];
}

export type CachedPeriodTuple<T> = [T, T, T, T];

// Compact tuple encoding for Students rows:
// [student_id, term_id, student_code, full_name, grade_level, room, seat_number, status]
type CompactStudentTuple = [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

export interface CachedRoomAssignment {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  maxScores: CachedPeriodTuple<number>;
  submissionStatuses: CachedPeriodTuple<SubmissionStatus>;
}

export interface CachedRoomScoreSnapshot {
  assignments: CachedRoomAssignment[];
  scoresByStudentId: Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  >;
}

export function ownRecordGet<T>(
  record: Record<string, T> | undefined,
  key: string,
): T | undefined {
  if (!record || !Object.prototype.hasOwnProperty.call(record, key)) {
    return undefined;
  }
  return record[key];
}

function hashBucket(key: string, bucketCount: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % bucketCount;
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function safeCacheGet<T>(ctx: ServiceContext, key: string): T | null {
  try {
    const raw = ctx.cache.get(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeCachePut(ctx: ServiceContext, key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value);
    if (utf8ByteLength(serialized) > MAX_CACHE_ENTRY_BYTES) {
      return;
    }
    ctx.cache.put(key, serialized, STUDENT_PORTAL_CACHE_TTL_SECONDS);
  } catch {
    // Graceful fallback: cache write failure must never fail a read path.
  }
}

function safeCacheRemove(ctx: ServiceContext, key: string): void {
  try {
    ctx.cache.remove(key);
  } catch {
    // Ignore cache removal errors so mutations still succeed cleanly.
  }
}

function formatBucketKey(prefix: string, bucketIndex: number): string {
  return `${prefix}${bucketIndex}`;
}

function studentRosterBucketKey(studentCode: string): string {
  return formatBucketKey(
    STUDENT_ROSTER_BUCKET_PREFIX,
    hashBucket(studentCode.trim(), STUDENT_ROSTER_BUCKET_COUNT),
  );
}

function studentAccountBucketKey(studentCode: string): string {
  return formatBucketKey(
    STUDENT_ACCOUNT_BUCKET_PREFIX,
    hashBucket(studentCode.trim(), STUDENT_ACCOUNT_BUCKET_COUNT),
  );
}

function roomScoresCacheKey(
  termId: string,
  gradeLevel: string,
  room: string,
): string {
  return `${ROOM_SCORES_CACHE_PREFIX}${encodeURIComponent(termId.trim())}:${encodeURIComponent(gradeLevel.trim())}:${encodeURIComponent(room.trim())}`;
}

function compareTermEntries(
  a: CachedStudentTermEntry,
  b: CachedStudentTermEntry,
): number {
  if (a.isActive !== b.isActive) {
    return a.isActive ? -1 : 1;
  }
  return (
    b.academicYear.localeCompare(a.academicYear, 'en', { numeric: true }) ||
    b.termNumber.localeCompare(a.termNumber, 'en', { numeric: true }) ||
    b.displayLabel.localeCompare(a.displayLabel, 'th', { numeric: true })
  );
}

function toCompactStudentTuple(row: SheetRow): CompactStudentTuple {
  return [
    row.student_id ?? '',
    row.term_id ?? '',
    (row.student_code ?? '').trim(),
    row.full_name ?? '',
    row.grade_level ?? '',
    row.room ?? '',
    row.seat_number ?? '0',
    row.status ?? '',
  ];
}

function fromCompactStudentTuple(tuple: CompactStudentTuple): SheetRow {
  return {
    student_id: tuple[0],
    term_id: tuple[1],
    student_code: tuple[2],
    full_name: tuple[3],
    grade_level: tuple[4],
    room: tuple[5],
    seat_number: tuple[6],
    status: tuple[7],
  };
}

function compactStudentAccountRow(row: SheetRow): SheetRow {
  return {
    student_code: (row.student_code ?? '').trim(),
    salt: row.salt ?? '',
    password_hash: row.password_hash ?? '',
    must_change_password: row.must_change_password ?? '',
    password_updated_at: row.password_updated_at ?? '',
  };
}

export function getCachedStudentTermsSnapshot(
  ctx: ServiceContext,
): CachedStudentTermsSnapshot {
  const cached = safeCacheGet<CachedStudentTermsSnapshot>(ctx, TERMS_CACHE_KEY);
  if (cached && Array.isArray(cached.terms)) {
    return cached;
  }

  const controlsByTerm = indexPeriodControlsByTerm(
    ctx.store.getRows('PeriodControls'),
  );
  const terms: CachedStudentTermEntry[] = ctx.store
    .getRows('Terms')
    .filter((row) => Boolean(row.term_id))
    .map((row) => {
      const termId = row.term_id ?? '';
      const controls = controlsByTerm.get(termId);
      const releasedPeriodKeys = GRADING_PERIOD_ORDER.filter((periodKey) =>
        parseStudentReleased(controls?.get(periodKey)?.student_released),
      );
      return {
        termId,
        academicYear: row.academic_year ?? '',
        termNumber: row.term_number ?? '',
        displayLabel: row.display_label ?? '',
        isActive: row.is_active === 'true',
        releasedPeriodKeys,
      };
    })
    .sort(compareTermEntries);

  const snapshot: CachedStudentTermsSnapshot = { terms };
  safeCachePut(ctx, TERMS_CACHE_KEY, snapshot);
  return snapshot;
}

function readOrPopulateStudentCodeBucket<TValue>(
  ctx: ServiceContext,
  studentCode: string,
  options: {
    prefix: string;
    bucketCount: number;
    loadRows: () => SheetRow[];
    addRow: (bucket: Record<string, TValue>, code: string, row: SheetRow) => void;
  },
): TValue | undefined {
  const normalizedCode = studentCode.trim();
  if (!normalizedCode) {
    return undefined;
  }

  const targetBucketIndex = hashBucket(normalizedCode, options.bucketCount);
  const targetKey = formatBucketKey(options.prefix, targetBucketIndex);
  const cachedBucket = safeCacheGet<Record<string, TValue>>(ctx, targetKey);
  if (cachedBucket) {
    return ownRecordGet(cachedBucket, normalizedCode);
  }

  // Populate only the requested bucket so a cache miss cannot overwrite an
  // unrelated bucket that was concurrently invalidated by another mutation.
  const bucket: Record<string, TValue> = Object.create(null) as Record<
    string,
    TValue
  >;
  for (const row of options.loadRows()) {
    const code = (row.student_code ?? '').trim();
    if (!code) {
      continue;
    }
    if (hashBucket(code, options.bucketCount) !== targetBucketIndex) {
      continue;
    }
    options.addRow(bucket, code, row);
  }

  safeCachePut(ctx, targetKey, bucket);
  return ownRecordGet(bucket, normalizedCode);
}

export function getCachedStudentRowsByCode(
  ctx: ServiceContext,
  studentCode: string,
): SheetRow[] {
  const tuples = readOrPopulateStudentCodeBucket<CompactStudentTuple[]>(
    ctx,
    studentCode,
    {
      prefix: STUDENT_ROSTER_BUCKET_PREFIX,
      bucketCount: STUDENT_ROSTER_BUCKET_COUNT,
      loadRows: () => ctx.store.getRows('Students'),
      addRow: (bucket, code, row) => {
        const compact = toCompactStudentTuple(row);
        const existing = ownRecordGet(bucket, code);
        if (existing) {
          existing.push(compact);
        } else {
          bucket[code] = [compact];
        }
      },
    },
  );
  return tuples ? tuples.map(fromCompactStudentTuple) : [];
}

export function getCachedStudentAccountByCode(
  ctx: ServiceContext,
  studentCode: string,
): SheetRow | undefined {
  return readOrPopulateStudentCodeBucket<SheetRow>(ctx, studentCode, {
    prefix: STUDENT_ACCOUNT_BUCKET_PREFIX,
    bucketCount: STUDENT_ACCOUNT_BUCKET_COUNT,
    loadRows: () => ctx.store.getRowsOrEmpty('StudentAccounts'),
    addRow: (bucket, code, row) => {
      bucket[code] = compactStudentAccountRow(row);
    },
  });
}

export function getCachedRoomScoreSnapshot(
  ctx: ServiceContext,
  termId: string,
  gradeLevel: string,
  room: string,
): CachedRoomScoreSnapshot {
  const cacheKey = roomScoresCacheKey(termId, gradeLevel, room);
  const cached = safeCacheGet<CachedRoomScoreSnapshot>(ctx, cacheKey);
  if (cached && Array.isArray(cached.assignments)) {
    return cached;
  }

  const matchingAssignments = ctx.store
    .getRows('TeachingAssignments')
    .filter(
      (row) =>
        row.term_id === termId &&
        row.grade_level === gradeLevel &&
        row.room === room,
    )
    .sort(compareAssignmentRows);

  if (matchingAssignments.length === 0) {
    const emptySnapshot: CachedRoomScoreSnapshot = {
      assignments: [],
      scoresByStudentId: {},
    };
    safeCachePut(ctx, cacheKey, emptySnapshot);
    return emptySnapshot;
  }

  const teacherNameById = new Map<string, string>();
  for (const teacherRow of ctx.store.getRows('Users')) {
    teacherNameById.set(teacherRow.user_id ?? '', teacherRow.full_name ?? '');
  }

  const assignmentIds = new Set<string>();
  const assignments: CachedRoomAssignment[] = matchingAssignments.map((row) => {
    const assignmentId = row.assignment_id ?? '';
    assignmentIds.add(assignmentId);
    const maxScores = parseMaxScores(row);
    const submissionStatuses = parseSubmissionStatuses(row);
    return {
      assignmentId,
      subjectCode: row.subject_code ?? '',
      subjectName: row.subject_name ?? '',
      teacherName: teacherNameById.get(row.teacher_id ?? '') ?? '',
      maxScores: [
        maxScores.pre_midterm,
        maxScores.midterm,
        maxScores.post_midterm,
        maxScores.final,
      ],
      submissionStatuses: [
        submissionStatuses.pre_midterm,
        submissionStatuses.midterm,
        submissionStatuses.post_midterm,
        submissionStatuses.final,
      ],
    };
  });

  const scoresByStudentId: Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  > = Object.create(null) as Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  >;
  for (const scoreRow of ctx.store.getRows('Scores')) {
    const assignmentId = scoreRow.assignment_id ?? '';
    const studentId = scoreRow.student_id ?? '';
    if (!studentId || !assignmentIds.has(assignmentId)) {
      continue;
    }
    const tuple: CachedPeriodTuple<number | null> = [
      parseScoreCell(scoreRow.pre_midterm),
      parseScoreCell(scoreRow.midterm),
      parseScoreCell(scoreRow.post_midterm),
      parseScoreCell(scoreRow.final),
    ];
    if (tuple.every((value) => value === null)) {
      continue;
    }
    const studentMap =
      ownRecordGet(scoresByStudentId, studentId) ??
      (Object.create(null) as Record<string, CachedPeriodTuple<number | null>>);
    studentMap[assignmentId] = tuple;
    scoresByStudentId[studentId] = studentMap;
  }

  const snapshot: CachedRoomScoreSnapshot = {
    assignments,
    scoresByStudentId,
  };
  safeCachePut(ctx, cacheKey, snapshot);
  return snapshot;
}

export function invalidateStudentTermsCache(ctx: ServiceContext): void {
  safeCacheRemove(ctx, TERMS_CACHE_KEY);
}

export function invalidateStudentRosterCache(
  ctx: ServiceContext,
  studentCodes: string | readonly string[],
): void {
  const codes = Array.isArray(studentCodes) ? studentCodes : [studentCodes];
  const keys = new Set<string>();
  for (const code of codes) {
    const normalized = code.trim();
    if (normalized) {
      keys.add(studentRosterBucketKey(normalized));
    }
  }
  for (const key of keys) {
    safeCacheRemove(ctx, key);
  }
}

export function invalidateStudentAccountCache(
  ctx: ServiceContext,
  studentCode: string,
): void {
  const normalized = studentCode.trim();
  if (!normalized) {
    return;
  }
  safeCacheRemove(ctx, studentAccountBucketKey(normalized));
}

export function invalidateStudentRoomScoresCache(
  ctx: ServiceContext,
  termId: string,
  gradeLevel: string,
  room: string,
): void {
  if (!termId.trim() || !gradeLevel.trim() || !room.trim()) {
    return;
  }
  safeCacheRemove(ctx, roomScoresCacheKey(termId, gradeLevel, room));
}

export function invalidateStudentRoomScoresForTeacher(
  ctx: ServiceContext,
  teacherId: string,
): void {
  const normalizedTeacherId = teacherId.trim();
  if (!normalizedTeacherId) {
    return;
  }
  const cacheKeys = new Set<string>();
  for (const row of ctx.store.getRows('TeachingAssignments')) {
    if ((row.teacher_id ?? '').trim() !== normalizedTeacherId) {
      continue;
    }
    const termId = (row.term_id ?? '').trim();
    const gradeLevel = (row.grade_level ?? '').trim();
    const room = (row.room ?? '').trim();
    if (termId && gradeLevel && room) {
      cacheKeys.add(roomScoresCacheKey(termId, gradeLevel, room));
    }
  }
  for (const key of cacheKeys) {
    safeCacheRemove(ctx, key);
  }
}
