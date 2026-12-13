import type { ApiClient } from '@shared/index.js';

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

export const cacheKeys = {
  terms: (token: string) => `${token}::terms`,
  teachers: (token: string) => `${token}::teachers`,
  students: (token: string, termId: string) => `${token}::students::${termId}`,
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
};

export function peekCached<T>(api: ApiClient, key: string): T | undefined {
  return getBucket(api).values.get(key) as T | undefined;
}

export function setCached<T>(api: ApiClient, key: string, value: T): void {
  getBucket(api).values.set(key, value);
}

export function invalidateCachePrefixes(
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

/**
 * Decorates an ApiClient with per-instance SWR caching, in-flight request
 * deduplication, and automatic cache invalidation on writes.
 */
export function createCachingApiClient(base: ApiClient): ApiClient {
  const cachedApi: ApiClient = {
    async login(input) {
      clearApiCache(cachedApi);
      return base.login(input);
    },

    getSession(token) {
      return base.getSession(token);
    },

    async logout(token) {
      clearApiCache(cachedApi);
      return base.logout(token);
    },

    changePassword(input) {
      return base.changePassword(input);
    },

    listTeachers(token) {
      return deduplicatedFetch(cachedApi, cacheKeys.teachers(token), () =>
        base.listTeachers(token),
      );
    },

    async createTeacher(input) {
      const result = await base.createTeacher(input);
      invalidateCachePrefixes(cachedApi, input.token, ['teachers', 'signatures']);
      return result;
    },

    async updateTeacher(input) {
      const result = await base.updateTeacher(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'teachers',
        'dashboard',
        'roomReport',
        'signatures',
      ]);
      return result;
    },

    async resetTeacherPassword(input) {
      await base.resetTeacherPassword(input);
    },

    async bulkImportTeachers(input) {
      const result = await base.bulkImportTeachers(input);
      invalidateCachePrefixes(cachedApi, input.token, ['teachers', 'signatures']);
      return result;
    },

    listTerms(token) {
      return deduplicatedFetch(cachedApi, cacheKeys.terms(token), () =>
        base.listTerms(token),
      );
    },

    async createTerm(input) {
      const result = await base.createTerm(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'terms',
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    async setActiveTerm(input) {
      const result = await base.setActiveTerm(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'terms',
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    async setGradingPeriodStatus(input) {
      const result = await base.setGradingPeriodStatus(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'terms',
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    listStudents(input) {
      if (!input.gradeLevel && !input.room) {
        return deduplicatedFetch(
          cachedApi,
          cacheKeys.students(input.token, input.termId),
          () => base.listStudents(input),
        );
      }
      return base.listStudents(input);
    },

    listAvailableRooms(token, termId) {
      return deduplicatedFetch(cachedApi, cacheKeys.rooms(token, termId), () =>
        base.listAvailableRooms(token, termId),
      );
    },

    async upsertStudent(input) {
      const result = await base.upsertStudent(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'students',
        'rooms',
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    async bulkImportStudents(input) {
      const result = await base.bulkImportStudents(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'students',
        'rooms',
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    listTeachingAssignments(token, termId) {
      return deduplicatedFetch(
        cachedApi,
        cacheKeys.assignments(token, termId),
        () => base.listTeachingAssignments(token, termId),
      );
    },

    async createTeachingAssignment(input) {
      const result = await base.createTeachingAssignment(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'assignments',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    async updateTeachingAssignment(input) {
      const result = await base.updateTeachingAssignment(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    getTeachingAssignmentDetail(token, assignmentId) {
      return deduplicatedFetch(
        cachedApi,
        cacheKeys.assignmentDetail(token, assignmentId),
        () => base.getTeachingAssignmentDetail(token, assignmentId),
      );
    },

    async saveScoreBatch(input) {
      const result = await base.saveScoreBatch(input);
      setCached(
        cachedApi,
        cacheKeys.assignmentDetail(input.token, input.assignmentId),
        result,
      );
      invalidateCachePrefixes(cachedApi, input.token, [
        'assignments',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    async submitGradingPeriod(input) {
      const result = await base.submitGradingPeriod(input);
      setCached(
        cachedApi,
        cacheKeys.assignmentDetail(input.token, input.assignmentId),
        result,
      );
      invalidateCachePrefixes(cachedApi, input.token, [
        'assignments',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    getAdminDashboard(token, termId) {
      return deduplicatedFetch(
        cachedApi,
        cacheKeys.adminDashboard(token, termId),
        () => base.getAdminDashboard(token, termId),
      );
    },

    async setPeriodOverrideUnlock(input) {
      const result = await base.setPeriodOverrideUnlock(input);
      invalidateCachePrefixes(cachedApi, input.token, [
        'assignments',
        'detail',
        'dashboard',
        'roomReport',
      ]);
      return result;
    },

    getConsolidatedExportData(input) {
      return base.getConsolidatedExportData(input);
    },

    getRoomScoreReport(input) {
      return deduplicatedFetch(
        cachedApi,
        cacheKeys.roomScoreReport(
          input.token,
          input.termId,
          input.gradeLevel,
          input.room,
        ),
        () => base.getRoomScoreReport(input),
      );
    },

    getSchoolProfile() {
      return base.getSchoolProfile();
    },

    updateSchoolProfile(input) {
      return base.updateSchoolProfile(input);
    },

    getSignatureDirectory(token) {
      return deduplicatedFetch(cachedApi, cacheKeys.signatures(token), () =>
        base.getSignatureDirectory(token),
      );
    },

    async updateMySignature(input) {
      const result = await base.updateMySignature(input);
      invalidateCachePrefixes(cachedApi, input.token, ['signatures']);
      return result;
    },

    async updateTeacherSignature(input) {
      const result = await base.updateTeacherSignature(input);
      invalidateCachePrefixes(cachedApi, input.token, ['signatures']);
      return result;
    },

    async updateDirectorSignature(input) {
      const result = await base.updateDirectorSignature(input);
      invalidateCachePrefixes(cachedApi, input.token, ['signatures']);
      return result;
    },
  };

  return cachedApi;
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
