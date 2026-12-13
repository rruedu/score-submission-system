import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type ApiError,
  type AuthenticatedStudent,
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
import { ChangePasswordForm } from '../app/ChangePasswordForm.js';
import { RetryBanner } from '../app/RetryBanner.js';
import { BrandLogoBadge } from '../app/SchoolBrandHeader.js';
import { SessionRestoreErrorView } from '../app/SessionRestoreErrorView.js';
import {
  confirmDialog,
  showSuccessToast,
  withLoadingPopup,
} from '../utils/popup.js';
import { StudentForcePasswordChangeView } from './StudentForcePasswordChangeView.js';
import { StudentLoginPage } from './StudentLoginPage.js';
import { StudentScoreView } from './StudentScoreView.js';

export const STUDENT_SESSION_TOKEN_KEY = 'score_system_student_session_token';

interface StudentPortalAppProps {
  api: ApiClient;
}

export function StudentPortalApp({ api: rawApi }: StudentPortalAppProps) {
  const [session, setSession] = useState<{
    token: string;
    student: AuthenticatedStudent;
  } | null>(null);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile>({
    schoolName: '',
    logoDataUrl: null,
    directorName: '',
    directorTitle: DEFAULT_DIRECTOR_TITLE,
  });
  const [restoring, setRestoring] = useState(() =>
    Boolean(window.localStorage.getItem(STUDENT_SESSION_TOKEN_KEY)),
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [retryNotice, setRetryNotice] = useState<RetryNotice | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const handleSessionExpiredRef = useRef<(error: ApiError) => void>(() => {});

  const api = useMemo(
    () =>
      withSessionExpiryGuard(rawApi, (error) => {
        handleSessionExpiredRef.current(error);
      }),
    [rawApi],
  );

  const clearLocalSession = useCallback((notice?: string | null) => {
    window.localStorage.removeItem(STUDENT_SESSION_TOKEN_KEY);
    setShowChangePassword(false);
    setRestoreError(null);
    setSession(null);
    if (notice !== undefined) {
      setLoginNotice(notice);
    }
  }, []);

  handleSessionExpiredRef.current = (error: ApiError) => {
    clearLocalSession(
      error.message || 'เซสชันนักเรียนหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    );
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
        // Keep empty SchoolProfile fallback when unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    const storedToken = window.localStorage.getItem(STUDENT_SESSION_TOKEN_KEY);
    if (!storedToken) {
      setRestoreError(null);
      setRestoring(false);
      return;
    }

    let cancelled = false;
    setRestoring(true);
    setRestoreError(null);
    api
      .studentGetSession(storedToken)
      .then((student) => {
        if (!cancelled) {
          setSession({ token: storedToken, student });
          setRestoreError(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (isSessionInvalidError(error)) {
          window.localStorage.removeItem(STUDENT_SESSION_TOKEN_KEY);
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

  const handleLogin = async (studentCode: string, password: string) => {
    const result = await withLoadingPopup('กำลังเข้าสู่ระบบ...', () =>
      api.studentLogin({ studentCode, password }),
    );
    setShowChangePassword(false);
    setLoginNotice(null);
    setRestoreError(null);
    if (result.student.scope === 'active') {
      window.localStorage.setItem(STUDENT_SESSION_TOKEN_KEY, result.token);
      showSuccessToast('เข้าสู่ระบบเรียบร้อยแล้ว');
    } else {
      window.localStorage.removeItem(STUDENT_SESSION_TOKEN_KEY);
    }
    setSession({ token: result.token, student: result.student });
  };

  const applyPasswordChange = async (
    newPassword: string,
    currentPassword?: string,
  ) => {
    if (!session) {
      return;
    }
    const updated = await withLoadingPopup('กำลังบันทึกรหัสผ่านใหม่...', () =>
      api.studentChangePassword({
        token: session.token,
        currentPassword,
        newPassword,
      }),
    );
    window.localStorage.setItem(STUDENT_SESSION_TOKEN_KEY, updated.token);
    setSession({ token: updated.token, student: updated.student });
  };

  const handleFirstPasswordChange = async (newPassword: string) => {
    await applyPasswordChange(newPassword);
    showSuccessToast('ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว');
  };

  const handleVoluntaryPasswordChange = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    await applyPasswordChange(newPassword, currentPassword);
  };

  const handleLogout = async () => {
    const confirmed = await confirmDialog(
      'ต้องการออกจากระบบใช่หรือไม่?',
      'คุณจะถูกนำกลับไปยังหน้าเข้าสู่ระบบพอร์ทัลนักเรียน',
      'ยืนยันออกจากระบบ',
    );
    if (!confirmed) {
      return;
    }
    clearLocalSession(null);
    showSuccessToast('ออกจากระบบเรียบร้อยแล้ว');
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
          title="พอร์ทัลนักเรียน"
          versionLabel="นักเรียน"
          message={restoreError}
          onRetry={() => setRestoreAttempt((prev) => prev + 1)}
          onSignOut={() => clearLocalSession(null)}
        />
      </>
    );
  }

  if (!session) {
    return (
      <>
        <RetryBanner notice={retryNotice} />
        <StudentLoginPage
          schoolProfile={schoolProfile}
          notice={loginNotice}
          onLogin={handleLogin}
        />
      </>
    );
  }

  if (session.student.scope === 'must_change_password') {
    return (
      <>
        <RetryBanner notice={retryNotice} />
        <StudentForcePasswordChangeView
          schoolProfile={schoolProfile}
          student={session.student}
          onSubmit={handleFirstPasswordChange}
          onCancel={() => clearLocalSession(null)}
        />
      </>
    );
  }

  const { student } = session;

  return (
    <div className="student-portal-shell">
      <RetryBanner notice={retryNotice} />
      <header className="student-topbar no-print">
        <div className="student-topbar-brand">
          <div className="brand-logo-box bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} />
          </div>
          <div>
            <div className="brand-title-row">
              <strong className="brand-title text-gradient-flow">
                พอร์ทัลนักเรียน
              </strong>
            </div>
            {schoolProfile.schoolName && (
              <div className="sidebar-school-sub">
                {schoolProfile.schoolName}
              </div>
            )}
          </div>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => setShowChangePassword((prev) => !prev)}
          >
            เปลี่ยนรหัสผ่าน
          </button>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => void handleLogout()}
          >
            ออกจากระบบ
          </button>
        </div>
      </header>

      <main className="student-portal-main stack">
        {showChangePassword ? (
          <div className="no-print">
            <ChangePasswordForm
              onSubmit={handleVoluntaryPasswordChange}
              onCancel={() => setShowChangePassword(false)}
            />
          </div>
        ) : (
          <StudentScoreView
            api={api}
            token={session.token}
            initialStudent={student}
            schoolProfile={schoolProfile}
            onSessionExpired={() => clearLocalSession()}
          />
        )}
      </main>
    </div>
  );
}
