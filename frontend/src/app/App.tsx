import { useEffect, useState } from 'react';
import type { ApiClient, AuthenticatedAccount } from '@shared/index.js';
import { DashboardShell } from './DashboardShell.js';
import { LoginPage } from './LoginPage.js';

const SESSION_TOKEN_KEY = 'score_system_session_token';

interface AppProps {
  api: ApiClient;
}

export function App({ api }: AppProps) {
  const [session, setSession] = useState<{
    token: string;
    account: AuthenticatedAccount;
  } | null>(null);
  const [restoring, setRestoring] = useState(() =>
    Boolean(window.localStorage.getItem(SESSION_TOKEN_KEY)),
  );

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

  const handleLogin = async (username: string, password: string) => {
    const result = await api.login({ username, password });
    window.localStorage.setItem(SESSION_TOKEN_KEY, result.token);
    setSession({ token: result.token, account: result.account });
  };

  const handleLogout = async () => {
    if (session) {
      await api.logout(session.token);
    }
    window.localStorage.removeItem(SESSION_TOKEN_KEY);
    setSession(null);
  };

  const handleChangePassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    if (!session) {
      return;
    }
    await api.changePassword({
      token: session.token,
      currentPassword,
      newPassword,
    });
  };

  if (restoring) {
    return (
      <main className="auth-layout">
        <p>กำลังตรวจสอบเซสชัน...</p>
      </main>
    );
  }

  if (!session) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <DashboardShell
      api={api}
      token={session.token}
      account={session.account}
      onChangePassword={handleChangePassword}
      onLogout={handleLogout}
    />
  );
}
