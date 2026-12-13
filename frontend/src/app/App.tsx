import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type ApiError,
  type AuthenticatedAccount,
  type SchoolProfile,
} from '@shared/index.js';
import {
  clearApiCache,
  createCachingApiClient,
  prefetchSessionWorkspace,
} from '../api/dataCache.js';
import {
  subscribeApiRetry,
  type RetryNotice,
} from '../api/httpApiClient.js';
import {
  isSessionInvalidError,
  withSessionExpiryGuard,
} from '../api/sessionGuard.js';
import { showSuccessToast, withLoadingPopup } from '../utils/popup.js';
import { DashboardShell } from './DashboardShell.js';
import { LoginPage } from './LoginPage.js';
import { RetryBanner } from './RetryBanner.js';
import { SessionRestoreErrorView } from './SessionRestoreErrorView.js';

const SESSION_TOKEN_KEY = 'score_system_session_token';

interface AppProps {
  api: ApiClient;
}

export function App({ api: rawApi }: AppProps) {
  const [session, setSession] = useState<{
    token: string;
    account: AuthenticatedAccount;
  } | null>(null);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile>({
    schoolName: '',
    logoDataUrl: null,
    directorName: '',
    directorTitle: DEFAULT_DIRECTOR_TITLE,
  });
  const [restoring, setRestoring] = useState(() =>
    Boolean(window.localStorage.getItem(SESSION_TOKEN_KEY)),
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [retryNotice, setRetryNotice] = useState<RetryNotice | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState<
    string | null
  >(null);
  const hasUnsavedGridChangesRef = useRef(false);
  const handleSessionExpiredRef = useRef<(error: ApiError) => void>(() => {});

  const api = useMemo(
    () =>
      createCachingApiClient(
        withSessionExpiryGuard(rawApi, (error) => {
          handleSessionExpiredRef.current(error);
        }),
      ),
    [rawApi],
  );

  const handleUnsavedGridChangesChange = useCallback((hasUnsaved: boolean) => {
    hasUnsavedGridChangesRef.current = hasUnsaved;
  }, []);

  const returnToLogin = useCallback(
    (notice?: string | null) => {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      clearApiCache(api);
      hasUnsavedGridChangesRef.current = false;
      setSessionExpiredBanner(null);
      setRestoreError(null);
      setSession(null);
      if (notice !== undefined) {
        setLoginNotice(notice);
      }
    },
    [api],
  );

  handleSessionExpiredRef.current = (error: ApiError) => {
    const message = error.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
    if (hasUnsavedGridChangesRef.current) {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      setSessionExpiredBanner(message);
      return;
    }
    returnToLogin(message);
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
        // Keep default empty SchoolProfile if backend settings aren't reachable yet
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    const storedToken = window.localStorage.getItem(SESSION_TOKEN_KEY);
    if (!storedToken) {
      setRestoreError(null);
      setRestoring(false);
      return;
    }

    let cancelled = false;
    setRestoring(true);
    setRestoreError(null);
    api
      .getSession(storedToken)
      .then((account) => {
        if (!cancelled) {
          setSession({ token: storedToken, account });
          setRestoreError(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (isSessionInvalidError(error)) {
          window.localStorage.removeItem(SESSION_TOKEN_KEY);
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
  }, [api, restoreAttempt]);

  useEffect(() => {
    if (!session) {
      return;
    }
    prefetchSessionWorkspace(api, session.token, session.account.role);
  }, [api, session]);

  const handleLogin = async (username: string, password: string) => {
    const result = await withLoadingPopup('กำลังเข้าสู่ระบบ...', () =>
      api.login({ username, password }),
    );
    window.localStorage.setItem(SESSION_TOKEN_KEY, result.token);
    setLoginNotice(null);
    setSessionExpiredBanner(null);
    setRestoreError(null);
    setSession({ token: result.token, account: result.account });
    showSuccessToast('เข้าสู่ระบบเรียบร้อยแล้ว');
  };

  const handleLogout = async () => {
    try {
      if (session) {
        await withLoadingPopup('กำลังออกจากระบบ...', () =>
          api.logout(session.token),
        );
      }
    } catch {
      // Always clear local session even if backend session expired or network failed
    } finally {
      returnToLogin(null);
    }
    showSuccessToast('ออกจากระบบเรียบร้อยแล้ว');
  };

  const handleChangePassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    if (!session) {
      return;
    }
    await withLoadingPopup('กำลังบันทึกรหัสผ่านใหม่...', () =>
      api.changePassword({
        token: session.token,
        currentPassword,
        newPassword,
      }),
    );
  };

  if (restoring) {
    return (
      <>
        <RetryBanner notice={retryNotice} />
        <main className="auth-layout">
          <p>กำลังตรวจสอบเซสชัน...</p>
        </main>
      </>
    );
  }

  if (!session && restoreError) {
    return (
      <>
        <RetryBanner notice={retryNotice} />
        <SessionRestoreErrorView
          schoolProfile={schoolProfile}
          title="ระบบส่งผลคะแนน"
          message={restoreError}
          onRetry={() => setRestoreAttempt((prev) => prev + 1)}
          onSignOut={() => returnToLogin(null)}
        />
      </>
    );
  }

  if (!session) {
    return (
      <>
        <RetryBanner notice={retryNotice} />
        <LoginPage
          schoolProfile={schoolProfile}
          notice={loginNotice}
          onLogin={handleLogin}
        />
      </>
    );
  }

  return (
    <>
      <RetryBanner notice={retryNotice} />
      <DashboardShell
        api={api}
        token={session.token}
        account={session.account}
        schoolProfile={schoolProfile}
        onSchoolProfileUpdated={setSchoolProfile}
        onChangePassword={handleChangePassword}
        onLogout={handleLogout}
        onUnsavedGridChangesChange={handleUnsavedGridChangesChange}
        sessionExpiredMessage={sessionExpiredBanner}
        onReturnToLogin={() => returnToLogin(sessionExpiredBanner)}
      />
    </>
  );
}
