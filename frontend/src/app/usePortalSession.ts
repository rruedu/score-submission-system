import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type ApiError,
  type SchoolProfile,
} from '@shared/index.js';
import {
  subscribeApiRetry,
  type RetryNotice,
} from '../api/httpApiClient.js';
import {
  isSessionInvalidError,
  withSessionExpiryGuard,
} from '../api/sessionGuard.js';

export interface PortalSessionState<TPrincipal> {
  token: string;
  principal: TPrincipal;
}

export interface PortalSessionConfig<TPrincipal> {
  rawApi: ApiClient;
  storageKey: string;
  restoreSession: (api: ApiClient, token: string) => Promise<TPrincipal>;
  defaultExpiredMessage: string;
  wrapClient?: (guardedApi: ApiClient) => ApiClient;
  onClearSession?: (api: ApiClient) => void;
  onBeforeExpiryRedirect?: (message: string) => boolean;
}

export function usePortalSession<TPrincipal>({
  rawApi,
  storageKey,
  restoreSession,
  defaultExpiredMessage,
  wrapClient,
  onClearSession,
  onBeforeExpiryRedirect,
}: PortalSessionConfig<TPrincipal>) {
  const [session, setSession] =
    useState<PortalSessionState<TPrincipal> | null>(null);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile>({
    schoolName: '',
    logoDataUrl: null,
    directorName: '',
    directorTitle: DEFAULT_DIRECTOR_TITLE,
  });
  const [restoring, setRestoring] = useState(() =>
    Boolean(window.localStorage.getItem(storageKey)),
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [retryNotice, setRetryNotice] = useState<RetryNotice | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const restoreSessionRef = useRef(restoreSession);
  restoreSessionRef.current = restoreSession;
  const onClearSessionRef = useRef(onClearSession);
  onClearSessionRef.current = onClearSession;
  const onBeforeExpiryRedirectRef = useRef(onBeforeExpiryRedirect);
  onBeforeExpiryRedirectRef.current = onBeforeExpiryRedirect;
  const handleSessionExpiredRef = useRef<(error: ApiError) => void>(() => {});

  const api = useMemo(() => {
    const guarded = withSessionExpiryGuard(rawApi, (error) => {
      handleSessionExpiredRef.current(error);
    });
    return wrapClient ? wrapClient(guarded) : guarded;
  }, [rawApi, wrapClient]);

  const clearSession = useCallback(
    (notice?: string | null) => {
      window.localStorage.removeItem(storageKey);
      onClearSessionRef.current?.(api);
      setRestoreError(null);
      setSession(null);
      if (notice !== undefined) {
        setLoginNotice(notice);
      }
    },
    [api, storageKey],
  );

  const establishSession = useCallback(
    (
      token: string,
      principal: TPrincipal,
      options?: { persist?: boolean },
    ) => {
      const shouldPersist = options?.persist ?? true;
      if (shouldPersist) {
        window.localStorage.setItem(storageKey, token);
      } else {
        window.localStorage.removeItem(storageKey);
      }
      setLoginNotice(null);
      setRestoreError(null);
      setSession({ token, principal });
    },
    [storageKey],
  );

  const retryRestore = useCallback(() => {
    setRestoreAttempt((prev) => prev + 1);
  }, []);

  handleSessionExpiredRef.current = (error: ApiError) => {
    const message = error.message || defaultExpiredMessage;
    if (onBeforeExpiryRedirectRef.current?.(message)) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    clearSession(message);
  };

  useEffect(() => {
    setRetryNotice(null);
    return subscribeApiRetry(rawApi, setRetryNotice);
  }, [rawApi]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSchoolProfile()
      .then((profile) => {
        if (!cancelled) {
          setSchoolProfile(profile);
        }
      })
      .catch(() => {
        // Keep default empty SchoolProfile when backend settings aren't reachable yet
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    const storedToken = window.localStorage.getItem(storageKey);
    if (!storedToken) {
      setRestoreError(null);
      setRestoring(false);
      return;
    }

    let cancelled = false;
    setRestoring(true);
    setRestoreError(null);
    restoreSessionRef
      .current(api, storedToken)
      .then((principal) => {
        if (!cancelled) {
          setSession({ token: storedToken, principal });
          setRestoreError(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (isSessionInvalidError(error)) {
          window.localStorage.removeItem(storageKey);
          setSession(null);
          setRestoreError(null);
        } else {
          setRestoreError(
            error instanceof Error
              ? error.message
              : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRestoring(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, storageKey, restoreAttempt]);

  return {
    api,
    session,
    schoolProfile,
    setSchoolProfile,
    restoring,
    restoreError,
    retryNotice,
    loginNotice,
    establishSession,
    clearSession,
    retryRestore,
  };
}
