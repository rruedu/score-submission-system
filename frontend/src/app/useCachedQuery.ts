import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type {
  ActionName,
  ApiClient,
  TeachingAssignmentSummary,
} from '@shared/index.js';
import { peekActionCache } from '../api/dataCache.js';
import { showSuccessToast, withColdLoadingPopup } from '../utils/popup.js';
import { getErrorMessage } from './errors.js';

export interface CachedQueryMeta {
  source: 'cache' | 'fetch';
  manual: boolean;
}

export interface UseCachedQueryOptions<T> {
  loadingTitle?: string;
  refreshTitle?: string;
  refreshSuccessToast?: string;
  errorFallback: string;
  /** Suppress SweetAlert2 cold-load/refresh popup (e.g., silent background reads). */
  silent?: boolean;
  /** Reset `data` to `undefined` whenever `args` becomes `null`. Defaults to `true`. */
  clearOnDisable?: boolean;
  /** Called on cache hydration (non-manual) and fresh fetch completion. */
  onData?: (data: T, meta: CachedQueryMeta) => void;
}

export interface UseCachedQueryResult<T> {
  data: T | undefined;
  setData: Dispatch<SetStateAction<T | undefined>>;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  clearError: () => void;
  reload: (options?: { manual?: boolean }) => Promise<T | undefined>;
}

/**
 * Deep SWR data-fetching hook over `ApiClient`.
 * Encapsulates cache hydration, stale-while-revalidate background refresh,
 * request-ID stale-response cancellation, cold-load SweetAlert2 popup, and
 * manual refresh toasts without leaking cache keys to views.
 */
export function useCachedQuery<K extends ActionName>(
  api: ApiClient,
  action: K,
  args: Parameters<ApiClient[K]> | null,
  options: UseCachedQueryOptions<Awaited<ReturnType<ApiClient[K]>>>,
): UseCachedQueryResult<Awaited<ReturnType<ApiClient[K]>>> {
  type T = Awaited<ReturnType<ApiClient[K]>>;

  const serializedArgs = args === null ? null : JSON.stringify(args);

  const [data, setData] = useState<T | undefined>(() =>
    args !== null ? peekActionCache(api, action, args) : undefined,
  );
  const [loading, setLoading] = useState<boolean>(() =>
    args !== null ? peekActionCache(api, action, args) === undefined : false,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const argsRef = useRef(args);
  argsRef.current = args;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const runFetch = useCallback(
    async (
      callArgs: Parameters<ApiClient[K]> | null,
      fetchOptions?: { manual?: boolean },
    ): Promise<T | undefined> => {
      const manual = Boolean(fetchOptions?.manual);
      const seq = ++requestSeqRef.current;

      if (callArgs === null) {
        if (optionsRef.current.clearOnDisable !== false) {
          setData(undefined);
        }
        setLoading(false);
        setRefreshing(false);
        return undefined;
      }

      const cached = peekActionCache(api, action, callArgs);
      if (cached !== undefined && !manual) {
        setData(cached);
        optionsRef.current.onData?.(cached, { source: 'cache', manual: false });
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(cached === undefined);
        setRefreshing(cached !== undefined);
      }

      setError(null);

      try {
        const opts = optionsRef.current;
        const invoke = () =>
          (
            api[action] as (
              ...params: Parameters<ApiClient[K]>
            ) => Promise<T>
          )(...callArgs);

        const shouldShowPopup =
          !opts.silent &&
          Boolean(opts.loadingTitle || opts.refreshTitle) &&
          (cached === undefined || manual);

        const popupTitle =
          manual && opts.refreshTitle
            ? opts.refreshTitle
            : opts.loadingTitle ?? opts.refreshTitle ?? 'กำลังโหลดข้อมูล...';

        const result = shouldShowPopup
          ? await withColdLoadingPopup(true, popupTitle, invoke)
          : await invoke();

        if (seq !== requestSeqRef.current) {
          return undefined;
        }

        setData(result);
        optionsRef.current.onData?.(result, { source: 'fetch', manual });
        if (manual && optionsRef.current.refreshSuccessToast) {
          showSuccessToast(optionsRef.current.refreshSuccessToast);
        }
        return result;
      } catch (err) {
        if (seq === requestSeqRef.current) {
          setError(getErrorMessage(err, optionsRef.current.errorFallback));
        }
        return undefined;
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, action],
  );

  useEffect(() => {
    void runFetch(argsRef.current);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [runFetch, serializedArgs]);

  const reload = useCallback(
    (reloadOptions?: { manual?: boolean }) =>
      runFetch(argsRef.current, reloadOptions),
    [runFetch],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    data,
    setData,
    loading,
    refreshing,
    error,
    clearError,
    reload,
  };
}

export interface UseTermAssignmentsOptions {
  enabled: boolean;
  initialAssignmentId?: string;
  autoSelectFirst?: boolean;
}

/**
 * Shared cascading loader for a Teacher's Teaching Assignments in a term,
 * keeping a valid `selectedAssignmentId` synced with cached and fresh lists.
 */
export function useTermAssignments(
  api: ApiClient,
  token: string,
  termId: string,
  options: UseTermAssignmentsOptions,
) {
  const { enabled, initialAssignmentId, autoSelectFirst = true } = options;
  const queryArgs: [string, string] | null =
    enabled && termId ? [token, termId] : null;

  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    () => {
      if (initialAssignmentId) {
        return initialAssignmentId;
      }
      if (!autoSelectFirst || !queryArgs) {
        return '';
      }
      const cached = peekActionCache(api, 'listTeachingAssignments', queryArgs);
      return cached?.[0]?.id ?? '';
    },
  );

  useEffect(() => {
    if (initialAssignmentId) {
      setSelectedAssignmentId(initialAssignmentId);
    }
  }, [initialAssignmentId]);

  const reconcileSelection = useCallback(
    (list: TeachingAssignmentSummary[]) => {
      if (list.length === 0) {
        setSelectedAssignmentId('');
        return;
      }
      setSelectedAssignmentId((prev) => {
        if (prev && list.some((a) => a.id === prev)) {
          return prev;
        }
        return autoSelectFirst ? list[0]!.id : '';
      });
    },
    [autoSelectFirst],
  );

  const query = useCachedQuery(api, 'listTeachingAssignments', queryArgs, {
    loadingTitle: 'กำลังโหลดรายวิชาที่สอน...',
    errorFallback: 'โหลดรายวิชาที่สอนไม่สำเร็จ',
    onData: reconcileSelection,
  });

  useEffect(() => {
    if (enabled && !termId) {
      setSelectedAssignmentId('');
    }
  }, [enabled, termId]);

  return {
    assignments: query.data ?? [],
    selectedAssignmentId,
    setSelectedAssignmentId,
    assignmentsLoading: query.loading,
    assignmentsRefreshing: query.refreshing,
    assignmentsError: query.error,
    reloadAssignments: query.reload,
  };
}
