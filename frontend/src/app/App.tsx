import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type AuthenticatedAccount,
  type SchoolProfile,
} from '@shared/index.js';
import {
  createCachingApiClient,
  prefetchSessionWorkspace,
} from '../api/dataCache.js';
import { showSuccessToast, withLoadingPopup } from '../utils/popup.js';
import { DashboardShell } from './DashboardShell.js';
import { LoginPage } from './LoginPage.js';

const SESSION_TOKEN_KEY = 'score_system_session_token';

interface AppProps {
  api: ApiClient;
}

export function App({ api: rawApi }: AppProps) {
  const api = useMemo(() => createCachingApiClient(rawApi), [rawApi]);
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
      setRestoring(false);
      return;
    }

    let cancelled = false;
    api
      .getSession(storedToken)
      .then((account) => {
        if (!cancelled) {
          setSession({ token: storedToken, account });
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.localStorage.removeItem(SESSION_TOKEN_KEY);
          setSession(null);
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
  }, [api]);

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
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      setSession(null);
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
      <main className="auth-layout">
        <p>กำลังตรวจสอบเซสชัน...</p>
      </main>
    );
  }

  if (!session) {
    return <LoginPage schoolProfile={schoolProfile} onLogin={handleLogin} />;
  }

  return (
    <DashboardShell
      api={api}
      token={session.token}
      account={session.account}
      schoolProfile={schoolProfile}
      onSchoolProfileUpdated={setSchoolProfile}
      onChangePassword={handleChangePassword}
      onLogout={handleLogout}
    />
  );
}
