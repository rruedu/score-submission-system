import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient, AuthenticatedAccount } from '@shared/index.js';
import {
  clearApiCache,
  createCachingApiClient,
  prefetchSessionWorkspace,
} from '../api/dataCache.js';
import { showSuccessToast, withLoadingPopup } from '../utils/popup.js';
import { PortalFrame } from './AuthCardFrame.js';
import { DashboardShell } from './DashboardShell.js';
import { LoginPage } from './LoginPage.js';
import { SessionRestoreErrorView } from './SessionRestoreErrorView.js';
import { usePortalSession } from './usePortalSession.js';

const SESSION_TOKEN_KEY = 'score_system_session_token';

const restoreStaffSession = (api: ApiClient, token: string) =>
  api.getSession(token);

interface AppProps {
  api: ApiClient;
}

export function App({ api: rawApi }: AppProps) {
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState<
    string | null
  >(null);
  const hasUnsavedGridChangesRef = useRef(false);

  const portal = usePortalSession<AuthenticatedAccount>({
    rawApi,
    storageKey: SESSION_TOKEN_KEY,
    restoreSession: restoreStaffSession,
    defaultExpiredMessage: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    wrapClient: createCachingApiClient,
    onClearSession: (guardedApi) => {
      clearApiCache(guardedApi);
      hasUnsavedGridChangesRef.current = false;
      setSessionExpiredBanner(null);
    },
    onBeforeExpiryRedirect: (message) => {
      if (hasUnsavedGridChangesRef.current) {
        setSessionExpiredBanner(message);
        return true;
      }
      return false;
    },
  });

  const handleUnsavedGridChangesChange = useCallback((hasUnsaved: boolean) => {
    hasUnsavedGridChangesRef.current = hasUnsaved;
  }, []);

  useEffect(() => {
    if (!portal.session) {
      return;
    }
    prefetchSessionWorkspace(
      portal.api,
      portal.session.token,
      portal.session.principal.role,
    );
  }, [portal.api, portal.session]);

  const handleLogin = async (username: string, password: string) => {
    const result = await withLoadingPopup('กำลังเข้าสู่ระบบ...', () =>
      portal.api.login({ username, password }),
    );
    setSessionExpiredBanner(null);
    portal.establishSession(result.token, result.account);
    showSuccessToast('เข้าสู่ระบบเรียบร้อยแล้ว');
  };

  const handleLogout = async () => {
    try {
      if (portal.session) {
        await withLoadingPopup('กำลังออกจากระบบ...', () =>
          portal.api.logout(portal.session!.token),
        );
      }
    } catch {
      // Always clear local session even if backend session expired or network failed
    } finally {
      portal.clearSession(null);
    }
    showSuccessToast('ออกจากระบบเรียบร้อยแล้ว');
  };

  const handleChangePassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    if (!portal.session) {
      return;
    }
    await withLoadingPopup('กำลังบันทึกรหัสผ่านใหม่...', () =>
      portal.api.changePassword({
        token: portal.session!.token,
        currentPassword,
        newPassword,
      }),
    );
  };

  let content = null;
  if (portal.restoring) {
    content = (
      <main className="auth-layout">
        <p>กำลังตรวจสอบเซสชัน...</p>
      </main>
    );
  } else if (!portal.session && portal.restoreError) {
    content = (
      <SessionRestoreErrorView
        schoolProfile={portal.schoolProfile}
        title="ระบบส่งผลคะแนน"
        message={portal.restoreError}
        onRetry={portal.retryRestore}
        onSignOut={() => portal.clearSession(null)}
      />
    );
  } else if (!portal.session) {
    content = (
      <LoginPage
        schoolProfile={portal.schoolProfile}
        notice={portal.loginNotice}
        onLogin={handleLogin}
      />
    );
  } else {
    content = (
      <DashboardShell
        api={portal.api}
        token={portal.session.token}
        account={portal.session.principal}
        schoolProfile={portal.schoolProfile}
        onSchoolProfileUpdated={portal.setSchoolProfile}
        onChangePassword={handleChangePassword}
        onLogout={handleLogout}
        onUnsavedGridChangesChange={handleUnsavedGridChangesChange}
        sessionExpiredMessage={sessionExpiredBanner}
        onReturnToLogin={() => portal.clearSession(sessionExpiredBanner)}
      />
    );
  }

  return <PortalFrame retryNotice={portal.retryNotice}>{content}</PortalFrame>;
}
