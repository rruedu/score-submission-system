import { useCallback, useState } from 'react';
import type { AcademicTerm, ApiClient } from '@shared/index.js';
import { peekActionCache } from '../api/dataCache.js';
import { useCachedQuery } from './useCachedQuery.js';

function resolveDefaultTermId(
  list: AcademicTerm[] | undefined,
  currentId?: string,
): string {
  if (!list || list.length === 0) {
    return '';
  }
  if (currentId && list.some((t) => t.id === currentId)) {
    return currentId;
  }
  const active = list.find((t) => t.isActive) ?? list[0];
  return active ? active.id : '';
}

export function useAcademicTerms(api: ApiClient, token: string) {
  const [selectedTermId, setSelectedTermId] = useState<string>(() =>
    resolveDefaultTermId(peekActionCache(api, 'listTerms', [token])),
  );

  const handleTermsData = useCallback((termList: AcademicTerm[]) => {
    setSelectedTermId((prev) => resolveDefaultTermId(termList, prev));
  }, []);

  const query = useCachedQuery(api, 'listTerms', [token], {
    silent: true,
    errorFallback: 'โหลดภาคเรียนไม่สำเร็จ',
    onData: handleTermsData,
  });

  const reloadTerms = useCallback(async () => {
    await query.reload();
  }, [query.reload]);

  return {
    terms: query.data ?? [],
    selectedTermId,
    setSelectedTermId,
    termsLoading: query.loading,
    termsError: query.error,
    reloadTerms,
  };
}
