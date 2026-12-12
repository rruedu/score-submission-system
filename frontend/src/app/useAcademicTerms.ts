import { useEffect, useState } from 'react';
import type { AcademicTerm, ApiClient } from '@shared/index.js';
import { getErrorMessage } from './errors.js';

export function useAcademicTerms(api: ApiClient, token: string) {
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [termsLoading, setTermsLoading] = useState(true);
  const [termsError, setTermsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setTermsLoading(true);
    api
      .listTerms(token)
      .then((termList) => {
        if (cancelled) {
          return;
        }
        setTerms(termList);
        const active = termList.find((t) => t.isActive) ?? termList[0];
        setSelectedTermId(active ? active.id : '');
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
  };
}
