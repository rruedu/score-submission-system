import { useCallback, useEffect, useState } from 'react';
import type { AcademicTerm, ApiClient } from '@shared/index.js';
import { cacheKeys, peekCached } from '../api/dataCache.js';
import { getErrorMessage } from './errors.js';

export function useAcademicTerms(api: ApiClient, token: string) {
  const initialCached = peekCached<AcademicTerm[]>(api, cacheKeys.terms(token));
  const [terms, setTerms] = useState<AcademicTerm[]>(() => initialCached ?? []);
  const [selectedTermId, setSelectedTermId] = useState<string>(() => {
    const active =
      initialCached?.find((t) => t.isActive) ?? initialCached?.[0];
    return active ? active.id : '';
  });
  const [termsLoading, setTermsLoading] = useState(!initialCached);
  const [termsError, setTermsError] = useState<string | null>(null);

  const reloadTerms = useCallback(async () => {
    const hasCached = Boolean(
      peekCached<AcademicTerm[]>(api, cacheKeys.terms(token)),
    );
    if (!hasCached) {
      setTermsLoading(true);
    }
    setTermsError(null);
    try {
      const termList = await api.listTerms(token);
      setTerms(termList);
      setSelectedTermId((prev) => {
        if (prev && termList.some((t) => t.id === prev)) {
          return prev;
        }
        const active = termList.find((t) => t.isActive) ?? termList[0];
        return active ? active.id : '';
      });
    } catch (error) {
      setTermsError(getErrorMessage(error, 'โหลดภาคเรียนไม่สำเร็จ'));
    } finally {
      setTermsLoading(false);
    }
  }, [api, token]);

  useEffect(() => {
    let cancelled = false;
    const cached = peekCached<AcademicTerm[]>(api, cacheKeys.terms(token));
    if (cached) {
      setTerms(cached);
      setSelectedTermId((prev) => {
        if (prev && cached.some((t) => t.id === prev)) {
          return prev;
        }
        const active = cached.find((t) => t.isActive) ?? cached[0];
        return active ? active.id : '';
      });
      setTermsLoading(false);
    } else {
      setTermsLoading(true);
    }

    api
      .listTerms(token)
      .then((termList) => {
        if (cancelled) {
          return;
        }
        setTerms(termList);
        setSelectedTermId((prev) => {
          if (prev && termList.some((t) => t.id === prev)) {
            return prev;
          }
          const active = termList.find((t) => t.isActive) ?? termList[0];
          return active ? active.id : '';
        });
      })
      .catch((error) => {
        if (!cancelled) {
          setTermsError(getErrorMessage(error, 'โหลดภาคเรียนไม่สำเร็จ'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTermsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, token]);

  return {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  };
}
