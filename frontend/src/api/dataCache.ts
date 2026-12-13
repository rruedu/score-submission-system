import { ACTION_NAMES, type ActionName, type ApiClient } from '@shared/index.js';

interface CacheBucket {
  values: Map<string, unknown>;
  inFlight: Map<string, Promise<unknown>>;
}

const buckets = new WeakMap<ApiClient, CacheBucket>();

function getBucket(api: ApiClient): CacheBucket {
  let bucket = buckets.get(api);
  if (!bucket) {
    bucket = {
      values: new Map(),
      inFlight: new Map(),
    };
    buckets.set(api, bucket);
  }
  return bucket;
}

const cacheKeys = {
  terms: (token: string) => `${token}::terms`,
  teachers: (token: string) => `${token}::teachers`,
  students: (token: string, termId: string) => `${token}::students::${termId}`,
  roomStudents: (
    token: string,
    termId: string,
    gradeLevel: string,
    room: string,
  ) => `${token}::roomStudents::${termId}::${gradeLevel}::${room}`,
  rooms: (token: string, termId: string) => `${token}::rooms::${termId}`,
  assignments: (token: string, termId: string) =>
    `${token}::assignments::${termId}`,
  assignmentDetail: (token: string, assignmentId: string) =>
    `${token}::detail::${assignmentId}`,
  adminDashboard: (token: string, termId: string) =>
    `${token}::dashboard::${termId}`,
  roomScoreReport: (
    token: string,
    termId: string,
    gradeLevel: string,
    room: string,
  ) => `${token}::roomReport::${termId}::${gradeLevel}::${room}`,
  signatures: (token: string) => `${token}::signatures`,
  auditLogs: (token: string, limit: number) => `${token}::auditLogs::${limit}`,
  studentAccounts: (token: string) => `${token}::studentAccounts`,
};

function peekCached<T>(api: ApiClient, key: string): T | undefined {
  return getBucket(api).values.get(key) as T | undefined;
}

function setCached<T>(api: ApiClient, key: string, value: T): void {
  getBucket(api).values.set(key, value);
}

function invalidateCachePrefixes(
  api: ApiClient,
  token: string,
  prefixes: readonly string[],
): void {
  const bucket = getBucket(api);
  for (const key of [...bucket.values.keys()]) {
    if (prefixes.some((p) => key.startsWith(`${token}::${p}`))) {
      bucket.values.delete(key);
    }
  }
}

export function clearApiCache(api: ApiClient): void {
  const bucket = getBucket(api);
  bucket.values.clear();
  bucket.inFlight.clear();
}

function deduplicatedFetch<T>(
  api: ApiClient,
  key: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const bucket = getBucket(api);
  const existing = bucket.inFlight.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const promise = fetcher()
    .then((result) => {
      bucket.values.set(key, result);
      return result;
    })
    .finally(() => {
      if (bucket.inFlight.get(key) === promise) {
        bucket.inFlight.delete(key);
      }
    });

  bucket.inFlight.set(key, promise);
  return promise;
}

interface ActionCachePolicy<K extends ActionName> {
  clearAll?: boolean;
  readKey?: (args: Parameters<ApiClient[K]>) => string | null;
  writeThroughKey?: (args: Parameters<ApiClient[K]>) => string;
  invalidate?: (args: Parameters<ApiClient[K]>) => {
    token: string;
    prefixes: readonly string[];
  };
}

type CachePolicyMap = {
  [K in ActionName]?: ActionCachePolicy<K>;
};

const TERM_INVALIDATION_PREFIXES = [
  'terms',
  'assignments',
  'detail',
  'dashboard',
  'roomReport',
  'studentAccounts',
] as const;

const STUDENT_INVALIDATION_PREFIXES = [
  'students',
  'roomStudents',
  'rooms',
  'assignments',
  'detail',
  'dashboard',
  'roomReport',
  'studentAccounts',
] as const;

const SCORE_INVALIDATION_PREFIXES = [
  'assignments',
  'dashboard',
  'roomReport',
] as const;

const CACHE_POLICY: CachePolicyMap = {
  login: { clearAll: true },
  logout: { clearAll: true },
  changePassword: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['auditLogs'],
    }),
  },

  listTeachers: { readKey: ([token]) => cacheKeys.teachers(token) },
  createTeacher: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['teachers', 'signatures'],
    }),
  },
  updateTeacher: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['teachers', 'dashboard', 'roomReport', 'signatures'],
    }),
  },
  resetTeacherPassword: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['auditLogs'],
    }),
  },
  bulkImportTeachers: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['teachers', 'signatures'],
    }),
  },

  listTerms: { readKey: ([token]) => cacheKeys.terms(token) },
  createTerm: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: TERM_INVALIDATION_PREFIXES,
    }),
  },
  setActiveTerm: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: TERM_INVALIDATION_PREFIXES,
    }),
  },
  setGradingPeriodStatus: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: TERM_INVALIDATION_PREFIXES,
    }),
  },
  setGradingPeriodRelease: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: TERM_INVALIDATION_PREFIXES,
    }),
  },

  listStudents: {
    readKey: ([input]) =>
      !input.gradeLevel && !input.room
        ? cacheKeys.students(input.token, input.termId)
        : null,
  },
  listRoomStudents: {
    readKey: ([input]) =>
      cacheKeys.roomStudents(
        input.token,
        input.termId,
        input.gradeLevel,
        input.room,
      ),
  },
  listAvailableRooms: {
    readKey: ([token, termId]) => cacheKeys.rooms(token, termId),
  },
  upsertStudent: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: STUDENT_INVALIDATION_PREFIXES,
    }),
  },
  bulkImportStudents: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: STUDENT_INVALIDATION_PREFIXES,
    }),
  },
  copyStudentsFromTerm: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: STUDENT_INVALIDATION_PREFIXES,
    }),
  },

  listTeachingAssignments: {
    readKey: ([token, termId]) => cacheKeys.assignments(token, termId),
  },
  createTeachingAssignment: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: SCORE_INVALIDATION_PREFIXES,
    }),
  },
  createTeachingAssignments: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: SCORE_INVALIDATION_PREFIXES,
    }),
  },
  updateTeachingAssignment: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['assignments', 'detail', 'dashboard', 'roomReport'],
    }),
  },
  updateTeachingAssignmentStudents: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['assignments', 'detail', 'dashboard', 'roomReport'],
    }),
  },
  deleteTeachingAssignment: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['assignments', 'detail', 'dashboard', 'roomReport'],
    }),
  },
  getTeachingAssignmentDetail: {
    readKey: ([token, assignmentId]) =>
      cacheKeys.assignmentDetail(token, assignmentId),
  },
  saveScoreBatch: {
    writeThroughKey: ([input]) =>
      cacheKeys.assignmentDetail(input.token, input.assignmentId),
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: SCORE_INVALIDATION_PREFIXES,
    }),
  },
  submitGradingPeriod: {
    writeThroughKey: ([input]) =>
      cacheKeys.assignmentDetail(input.token, input.assignmentId),
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: SCORE_INVALIDATION_PREFIXES,
    }),
  },

  getAdminDashboard: {
    readKey: ([token, termId]) => cacheKeys.adminDashboard(token, termId),
  },
  setPeriodOverrideUnlock: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['assignments', 'detail', 'dashboard', 'roomReport'],
    }),
  },
  getRoomScoreReport: {
    readKey: ([input]) =>
      cacheKeys.roomScoreReport(
        input.token,
        input.termId,
        input.gradeLevel,
        input.room,
      ),
  },
  updateRoomAdvisors: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['roomReport'],
    }),
  },
  listAuditLogs: {
    readKey: ([input]) => cacheKeys.auditLogs(input.token, input.limit ?? 200),
  },
  listStudentAccounts: {
    readKey: ([token]) => cacheKeys.studentAccounts(token),
  },
  resetStudentPassword: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['studentAccounts'],
    }),
  },

  updateSchoolProfile: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['auditLogs'],
    }),
  },

  getSignatureDirectory: {
    readKey: ([token]) => cacheKeys.signatures(token),
  },
  updateMySignature: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['signatures'],
    }),
  },
  updateTeacherSignature: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['signatures'],
    }),
  },
  updateDirectorSignature: {
    invalidate: ([input]) => ({
      token: input.token,
      prefixes: ['signatures'],
    }),
  },
};

/**
 * Reads a cached action response without exposing internal cache key encoding.
 * Intended for the query hook module (`useCachedQuery`).
 */
export function peekActionCache<K extends ActionName>(
  api: ApiClient,
  action: K,
  args: Parameters<ApiClient[K]>,
): Awaited<ReturnType<ApiClient[K]>> | undefined {
  const policy = CACHE_POLICY[action] as
    | ActionCachePolicy<K>
    | undefined;
  const key = policy?.readKey?.(args) ?? null;
  if (!key) {
    return undefined;
  }
  return peekCached<Awaited<ReturnType<ApiClient[K]>>>(api, key);
}

/**
 * Decorates an ApiClient with per-instance SWR caching, in-flight request
 * deduplication, and automatic cache invalidation driven by CACHE_POLICY.
 */
export function createCachingApiClient(base: ApiClient): ApiClient {
  const cachedApi = {} as Record<
    ActionName,
    (...args: unknown[]) => Promise<unknown>
  >;

  for (const action of ACTION_NAMES) {
    const policy = CACHE_POLICY[action] as
      | ActionCachePolicy<ActionName>
      | undefined;

    cachedApi[action] = async (...args: unknown[]) => {
      const invokeBase = () =>
        (base[action] as (...callArgs: unknown[]) => Promise<unknown>)(...args);

      if (!policy) {
        return invokeBase();
      }
      if (policy.clearAll) {
        clearApiCache(cachedApi as unknown as ApiClient);
        return invokeBase();
      }
      if (policy.readKey) {
        const key = policy.readKey(args as never);
        if (key !== null) {
          return deduplicatedFetch(
            cachedApi as unknown as ApiClient,
            key,
            invokeBase,
          );
        }
        return invokeBase();
      }

      const result = await invokeBase();
      if (policy.writeThroughKey) {
        setCached(
          cachedApi as unknown as ApiClient,
          policy.writeThroughKey(args as never),
          result,
        );
      }
      if (policy.invalidate) {
        const { token, prefixes } = policy.invalidate(args as never);
        invalidateCachePrefixes(
          cachedApi as unknown as ApiClient,
          token,
          prefixes.includes('auditLogs')
            ? prefixes
            : [...prefixes, 'auditLogs'],
        );
      }
      return result;
    };
  }

  return cachedApi as unknown as ApiClient;
}

/** Warms commonly accessed data right after authentication so first tab switches feel instant. */
export function prefetchSessionWorkspace(
  api: ApiClient,
  token: string,
  role: 'admin' | 'teacher',
): void {
  void api
    .listTerms(token)
    .then((terms) => {
      const activeTerm = terms.find((t) => t.isActive) ?? terms[0];
      if (!activeTerm) {
        return;
      }
      if (role === 'teacher') {
        void api.listAvailableRooms(token, activeTerm.id).catch(() => {});
        void api
          .listTeachingAssignments(token, activeTerm.id)
          .then((assignments) => {
            const first = assignments[0];
            if (first) {
              void api
                .getTeachingAssignmentDetail(token, first.id)
                .catch(() => {});
            }
          })
          .catch(() => {});
      } else {
        void api.listTeachers(token).catch(() => {});
        void api.getAdminDashboard(token, activeTerm.id).catch(() => {});
      }
    })
    .catch(() => {});
}
