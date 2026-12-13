import {
  GRADING_PERIOD_ORDER,
  type GradingPeriodKey,
  type MaxScoresByPeriod,
  type ScoreValuesByPeriod,
  type StudentStatus,
  type SubmissionStatus,
  type SubmissionStatusByPeriod,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
import type { CacheStore } from './ports.js';
import type {
  SheetName,
  SheetRow,
  SheetStore,
  UpsertRowsOptions,
} from './sheetStore.js';
import {
  indexPeriodControlsByTerm,
  loadRoomAssignmentsWithScores,
  parseStudentReleased,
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

export interface StudentPortalReadOptions {
  authoritative?: boolean;
}

export interface StudentPortalTermEntry {
  termId: string;
  academicYear: string;
  termNumber: string;
  displayLabel: string;
  isActive: boolean;
  releasedPeriodKeys: GradingPeriodKey[];
}

export interface StudentPortalEnrollment {
  studentId: string;
  termId: string;
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status: StudentStatus;
}

export interface StudentAccountCredential {
  studentCode: string;
  salt: string;
  passwordHash: string;
  mustChangePassword: boolean;
  passwordUpdatedAt: string;
}

export interface StudentPortalRoomAssignment {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  maxScores: MaxScoresByPeriod;
  submissionStatuses: SubmissionStatusByPeriod;
  enrolledStudentIds: string[] | null;
}

export interface StudentPortalRoomScores {
  readonly assignments: readonly StudentPortalRoomAssignment[];
  getStudentAssignmentScores(
    studentId: string,
    assignmentId: string,
  ): ScoreValuesByPeriod | undefined;
}

// Private compact cache wire representations (never exposed outside this module).
type CachedPeriodTuple<T> = [T, T, T, T];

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

interface CachedStudentTermsSnapshot {
  terms: StudentPortalTermEntry[];
}

interface CompactAccountCacheEntry {
  studentCode: string;
  salt: string;
  passwordHash: string;
  mustChangePassword: boolean;
  passwordUpdatedAt: string;
}

interface CachedRoomAssignment {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  maxScores: CachedPeriodTuple<number>;
  submissionStatuses: CachedPeriodTuple<SubmissionStatus>;
  enrolledStudentIds?: string[] | null;
}

interface CachedRoomScoreSnapshot {
  assignments: CachedRoomAssignment[];
  scoresByStudentId: Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  >;
}

function ownRecordGet<T>(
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

function safeCacheRemove(cache: CacheStore, key: string): void {
  try {
    cache.remove(key);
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
  a: StudentPortalTermEntry,
  b: StudentPortalTermEntry,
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

function parseSeatNumber(raw: string | undefined): number {
  const parsed = Number(raw ?? '0');
  return Number.isFinite(parsed) ? parsed : 0;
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

function fromCompactStudentTuple(
  tuple: CompactStudentTuple,
): StudentPortalEnrollment {
  return {
    studentId: tuple[0],
    termId: tuple[1],
    studentCode: tuple[2],
    fullName: tuple[3],
    gradeLevel: tuple[4],
    room: tuple[5],
    seatNumber: parseSeatNumber(tuple[6]),
    status: tuple[7] === 'withdrawn' ? 'withdrawn' : 'active',
  };
}

function toStudentEnrollment(row: SheetRow): StudentPortalEnrollment {
  return {
    studentId: row.student_id ?? '',
    termId: row.term_id ?? '',
    studentCode: (row.student_code ?? '').trim(),
    fullName: row.full_name ?? '',
    gradeLevel: row.grade_level ?? '',
    room: row.room ?? '',
    seatNumber: parseSeatNumber(row.seat_number),
    status: row.status === 'withdrawn' ? 'withdrawn' : 'active',
  };
}

function toStudentAccountCredential(row: SheetRow): StudentAccountCredential {
  return {
    studentCode: (row.student_code ?? '').trim(),
    salt: row.salt ?? '',
    passwordHash: row.password_hash ?? '',
    mustChangePassword: row.must_change_password === 'true',
    passwordUpdatedAt: row.password_updated_at ?? '',
  };
}

function fromPeriodTuple<T>(tuple: CachedPeriodTuple<T>): Record<GradingPeriodKey, T> {
  return {
    pre_midterm: tuple[0],
    midterm: tuple[1],
    post_midterm: tuple[2],
    final: tuple[3],
  };
}

function toPeriodTuple<T>(record: Record<GradingPeriodKey, T>): CachedPeriodTuple<T> {
  return [
    record.pre_midterm,
    record.midterm,
    record.post_midterm,
    record.final,
  ];
}

function decodeRoomScores(
  snapshot: CachedRoomScoreSnapshot,
): StudentPortalRoomScores {
  const assignments: StudentPortalRoomAssignment[] = snapshot.assignments.map(
    (entry) => ({
      assignmentId: entry.assignmentId,
      subjectCode: entry.subjectCode,
      subjectName: entry.subjectName,
      teacherName: entry.teacherName,
      maxScores: fromPeriodTuple(entry.maxScores),
      submissionStatuses: fromPeriodTuple(entry.submissionStatuses),
      enrolledStudentIds: entry.enrolledStudentIds ?? null,
    }),
  );

  return {
    assignments,
    getStudentAssignmentScores(
      studentId: string,
      assignmentId: string,
    ): ScoreValuesByPeriod | undefined {
      const byAssignment = ownRecordGet(snapshot.scoresByStudentId, studentId);
      const tuple = ownRecordGet(byAssignment, assignmentId);
      return tuple ? fromPeriodTuple(tuple) : undefined;
    },
  };
}

function loadStudentTermsFromStore(
  ctx: ServiceContext,
): StudentPortalTermEntry[] {
  const controlsByTerm = indexPeriodControlsByTerm(
    ctx.store.getRows('PeriodControls'),
  );
  return ctx.store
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
}

export function readStudentTerms(
  ctx: ServiceContext,
  options: StudentPortalReadOptions = {},
): StudentPortalTermEntry[] {
  if (options.authoritative) {
    return loadStudentTermsFromStore(ctx);
  }
  const cached = safeCacheGet<CachedStudentTermsSnapshot>(ctx, TERMS_CACHE_KEY);
  if (cached && Array.isArray(cached.terms)) {
    return cached.terms;
  }

  const terms = loadStudentTermsFromStore(ctx);
  safeCachePut(ctx, TERMS_CACHE_KEY, { terms } satisfies CachedStudentTermsSnapshot);
  return terms;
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

export function readStudentEnrollmentsByCode(
  ctx: ServiceContext,
  studentCode: string,
  options: StudentPortalReadOptions = {},
): StudentPortalEnrollment[] {
  const normalizedCode = studentCode.trim();
  if (!normalizedCode) {
    return [];
  }
  if (options.authoritative) {
    return ctx.store
      .getRows('Students')
      .filter((row) => (row.student_code ?? '').trim() === normalizedCode)
      .map(toStudentEnrollment);
  }

  const tuples = readOrPopulateStudentCodeBucket<CompactStudentTuple[]>(
    ctx,
    normalizedCode,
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

export function readStudentAccountByCode(
  ctx: ServiceContext,
  studentCode: string,
  options: StudentPortalReadOptions = {},
): StudentAccountCredential | undefined {
  const normalizedCode = studentCode.trim();
  if (!normalizedCode) {
    return undefined;
  }
  if (options.authoritative) {
    const row = ctx.store
      .getRowsOrEmpty('StudentAccounts')
      .find((entry) => (entry.student_code ?? '').trim() === normalizedCode);
    return row ? toStudentAccountCredential(row) : undefined;
  }

  return readOrPopulateStudentCodeBucket<CompactAccountCacheEntry>(
    ctx,
    normalizedCode,
    {
      prefix: STUDENT_ACCOUNT_BUCKET_PREFIX,
      bucketCount: STUDENT_ACCOUNT_BUCKET_COUNT,
      loadRows: () => ctx.store.getRowsOrEmpty('StudentAccounts'),
      addRow: (bucket, code, row) => {
        bucket[code] = toStudentAccountCredential(row);
      },
    },
  );
}

export function readStudentRoomScores(
  ctx: ServiceContext,
  termId: string,
  gradeLevel: string,
  room: string,
): StudentPortalRoomScores {
  const cacheKey = roomScoresCacheKey(termId, gradeLevel, room);
  const cached = safeCacheGet<CachedRoomScoreSnapshot>(ctx, cacheKey);
  if (cached && Array.isArray(cached.assignments)) {
    return decodeRoomScores(cached);
  }

  const joined = loadRoomAssignmentsWithScores(
    ctx.store,
    termId,
    gradeLevel,
    room,
  );
  const scoresByStudentId: Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  > = Object.create(null) as Record<
    string,
    Record<string, CachedPeriodTuple<number | null>>
  >;

  const assignments: CachedRoomAssignment[] = joined.map((entry) => {
    for (const [studentId, scores] of entry.scoresByStudentId.entries()) {
      const studentMap =
        ownRecordGet(scoresByStudentId, studentId) ??
        (Object.create(null) as Record<
          string,
          CachedPeriodTuple<number | null>
        >);
      studentMap[entry.assignmentId] = toPeriodTuple(scores);
      scoresByStudentId[studentId] = studentMap;
    }
    return {
      assignmentId: entry.assignmentId,
      subjectCode: entry.subjectCode,
      subjectName: entry.subjectName,
      teacherName: entry.teacherName,
      maxScores: toPeriodTuple(entry.maxScores),
      submissionStatuses: toPeriodTuple(entry.submissionStatuses),
      enrolledStudentIds: entry.enrolledStudentIds,
    };
  });

  const snapshot: CachedRoomScoreSnapshot = {
    assignments,
    scoresByStudentId,
  };
  safeCachePut(ctx, cacheKey, snapshot);
  return decodeRoomScores(snapshot);
}

const PORTAL_CACHED_SHEETS = new Set<SheetName>([
  'Terms',
  'PeriodControls',
  'Students',
  'StudentAccounts',
  'TeachingAssignments',
  'Scores',
  'Users',
]);

const ASSIGNMENT_PORTAL_RELEVANT_FIELDS = [
  'term_id',
  'grade_level',
  'room',
  'teacher_id',
  'subject_code',
  'subject_name',
  'max_pre_midterm',
  'max_midterm',
  'max_post_midterm',
  'max_final',
  'submission_status_json',
  'enrolled_student_ids_json',
] as const;

function hasAssignmentPortalRelevantChange(
  before: SheetRow,
  after: SheetRow,
): boolean {
  return ASSIGNMENT_PORTAL_RELEVANT_FIELDS.some(
    (field) => (before[field] ?? '') !== (after[field] ?? ''),
  );
}

function addRoomKeyFromRow(keys: Set<string>, row: SheetRow): void {
  const termId = (row.term_id ?? '').trim();
  const gradeLevel = (row.grade_level ?? '').trim();
  const room = (row.room ?? '').trim();
  if (termId && gradeLevel && room) {
    keys.add(roomScoresCacheKey(termId, gradeLevel, room));
  }
}

function evictKeys(cache: CacheStore, keys: Iterable<string>): void {
  for (const key of keys) {
    safeCacheRemove(cache, key);
  }
}

function evictStudentRosterBuckets(
  cache: CacheStore,
  codes: Iterable<string>,
): void {
  const keys = new Set<string>();
  for (const code of codes) {
    const normalized = code.trim();
    if (normalized) {
      keys.add(studentRosterBucketKey(normalized));
    }
  }
  evictKeys(cache, keys);
}

function evictStudentAccountBuckets(
  cache: CacheStore,
  codes: Iterable<string>,
): void {
  const keys = new Set<string>();
  for (const code of codes) {
    const normalized = code.trim();
    if (normalized) {
      keys.add(studentAccountBucketKey(normalized));
    }
  }
  evictKeys(cache, keys);
}

function evictRoomsForAssignmentIds(
  inner: SheetStore,
  cache: CacheStore,
  assignmentIds: ReadonlySet<string>,
): void {
  if (assignmentIds.size === 0) {
    return;
  }
  const keys = new Set<string>();
  for (const row of inner.getRowsOrEmpty('TeachingAssignments')) {
    if (assignmentIds.has((row.assignment_id ?? '').trim())) {
      addRoomKeyFromRow(keys, row);
    }
  }
  evictKeys(cache, keys);
}

function evictRoomsForTeacherIds(
  inner: SheetStore,
  cache: CacheStore,
  teacherIds: ReadonlySet<string>,
): void {
  if (teacherIds.size === 0) {
    return;
  }
  const keys = new Set<string>();
  for (const row of inner.getRowsOrEmpty('TeachingAssignments')) {
    if (teacherIds.has((row.teacher_id ?? '').trim())) {
      addRoomKeyFromRow(keys, row);
    }
  }
  evictKeys(cache, keys);
}

function invalidateForSheetRows(
  inner: SheetStore,
  cache: CacheStore,
  name: SheetName,
  rows: readonly SheetRow[],
): void {
  if (rows.length === 0) {
    return;
  }
  switch (name) {
    case 'Terms':
    case 'PeriodControls':
      safeCacheRemove(cache, TERMS_CACHE_KEY);
      return;
    case 'Students':
      evictStudentRosterBuckets(
        cache,
        rows.map((row) => row.student_code ?? ''),
      );
      return;
    case 'StudentAccounts':
      evictStudentAccountBuckets(
        cache,
        rows.map((row) => row.student_code ?? ''),
      );
      return;
    case 'TeachingAssignments': {
      const keys = new Set<string>();
      for (const row of rows) {
        addRoomKeyFromRow(keys, row);
      }
      evictKeys(cache, keys);
      return;
    }
    case 'Scores': {
      const assignmentIds = new Set<string>();
      for (const row of rows) {
        const assignmentId = (row.assignment_id ?? '').trim();
        if (assignmentId) {
          assignmentIds.add(assignmentId);
        }
      }
      evictRoomsForAssignmentIds(inner, cache, assignmentIds);
      return;
    }
    case 'Users': {
      const teacherIds = new Set<string>();
      for (const row of rows) {
        const userId = (row.user_id ?? '').trim();
        if (userId) {
          teacherIds.add(userId);
        }
      }
      evictRoomsForTeacherIds(inner, cache, teacherIds);
      return;
    }
    default:
      return;
  }
}

function invalidateForUpdatedPairs(
  inner: SheetStore,
  cache: CacheStore,
  name: SheetName,
  pairs: readonly { before: SheetRow; after: SheetRow }[],
): void {
  if (pairs.length === 0) {
    return;
  }
  switch (name) {
    case 'Terms':
    case 'PeriodControls':
      safeCacheRemove(cache, TERMS_CACHE_KEY);
      return;
    case 'Students': {
      const codes: string[] = [];
      for (const { before, after } of pairs) {
        codes.push(before.student_code ?? '', after.student_code ?? '');
      }
      evictStudentRosterBuckets(cache, codes);
      return;
    }
    case 'StudentAccounts': {
      const codes: string[] = [];
      for (const { before, after } of pairs) {
        codes.push(before.student_code ?? '', after.student_code ?? '');
      }
      evictStudentAccountBuckets(cache, codes);
      return;
    }
    case 'TeachingAssignments': {
      const keys = new Set<string>();
      for (const { before, after } of pairs) {
        if (!hasAssignmentPortalRelevantChange(before, after)) {
          continue;
        }
        addRoomKeyFromRow(keys, before);
        addRoomKeyFromRow(keys, after);
      }
      evictKeys(cache, keys);
      return;
    }
    case 'Scores': {
      const assignmentIds = new Set<string>();
      for (const { before, after } of pairs) {
        const beforeId = (before.assignment_id ?? '').trim();
        const afterId = (after.assignment_id ?? '').trim();
        if (beforeId) assignmentIds.add(beforeId);
        if (afterId) assignmentIds.add(afterId);
      }
      evictRoomsForAssignmentIds(inner, cache, assignmentIds);
      return;
    }
    case 'Users': {
      const renamedTeacherIds = new Set<string>();
      for (const { before, after } of pairs) {
        if ((before.full_name ?? '') === (after.full_name ?? '')) {
          continue;
        }
        const beforeId = (before.user_id ?? '').trim();
        const afterId = (after.user_id ?? '').trim();
        if (beforeId) renamedTeacherIds.add(beforeId);
        if (afterId) renamedTeacherIds.add(afterId);
      }
      evictRoomsForTeacherIds(inner, cache, renamedTeacherIds);
      return;
    }
    default:
      return;
  }
}

export function createStudentPortalInvalidatingSheetStore(
  inner: SheetStore,
  cache: CacheStore,
): SheetStore {
  return {
    withLock<T>(fn: () => T): T {
      return inner.withLock(fn);
    },
    ensureSheet(name, headers) {
      inner.ensureSheet(name, headers);
    },
    listSheets() {
      return inner.listSheets();
    },
    getRows(name) {
      return inner.getRows(name);
    },
    getRowsOrEmpty(name) {
      return inner.getRowsOrEmpty(name);
    },
    appendRows(name, rows) {
      inner.appendRows(name, rows);
      if (
        rows.length === 0 ||
        !PORTAL_CACHED_SHEETS.has(name) ||
        name === 'Users'
      ) {
        return;
      }
      invalidateForSheetRows(inner, cache, name, rows);
    },
    updateRows(name, predicate, updater) {
      if (!PORTAL_CACHED_SHEETS.has(name)) {
        return inner.updateRows(name, predicate, updater);
      }
      const pairs: Array<{ before: SheetRow; after: SheetRow }> = [];
      const count = inner.updateRows(name, predicate, (row) => {
        const before = { ...row };
        const after = updater(row);
        pairs.push({ before, after: { ...after } });
        return after;
      });
      if (count > 0) {
        invalidateForUpdatedPairs(inner, cache, name, pairs);
      }
      return count;
    },
    upsertRows(name, keyFields, entries, options) {
      if (entries.length === 0 || !PORTAL_CACHED_SHEETS.has(name)) {
        inner.upsertRows(name, keyFields, entries, options);
        return;
      }
      const baseMerge =
        options?.merge ??
        ((existing: SheetRow, incoming: SheetRow): SheetRow => ({
          ...existing,
          ...incoming,
        }));
      const mergedPairs: Array<{ before: SheetRow; after: SheetRow }> = [];
      const wrappedOptions: UpsertRowsOptions = {
        ...options,
        merge: (existing, incoming) => {
          const before = { ...existing };
          const after = baseMerge(existing, incoming);
          mergedPairs.push({ before, after: { ...after } });
          return after;
        },
      };
      inner.upsertRows(name, keyFields, entries, wrappedOptions);
      if (name === 'Users') {
        invalidateForUpdatedPairs(inner, cache, name, mergedPairs);
        return;
      }
      invalidateForSheetRows(inner, cache, name, [
        ...entries,
        ...mergedPairs.flatMap(({ before, after }) => [before, after]),
      ]);
    },
    deleteRows(name, predicate) {
      if (!PORTAL_CACHED_SHEETS.has(name)) {
        return inner.deleteRows(name, predicate);
      }
      const deletedRows: SheetRow[] = [];
      const count = inner.deleteRows(name, (row) => {
        const shouldDelete = predicate(row);
        if (shouldDelete) {
          deletedRows.push({ ...row });
        }
        return shouldDelete;
      });
      if (count > 0) {
        invalidateForSheetRows(inner, cache, name, deletedRows);
      }
      return count;
    },
  };
}
