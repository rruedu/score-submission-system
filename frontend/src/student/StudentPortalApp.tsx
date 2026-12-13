import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type AuthenticatedStudent,
  type SchoolProfile,
} from '@shared/index.js';
import {
  subscribeApiRetry,
  type RetryNotice,
} from '../api/httpApiClient.js';
import { ChangePasswordForm } from '../app/ChangePasswordForm.js';
import { BrandLogoBadge } from '../app/SchoolBrandHeader.js';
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

export function StudentPortalApp({ api }: StudentPortalAppProps) {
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
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [retryNotice, setRetryNotice] = useState<RetryNotice | null>(null);

  useEffect(() => {
    setRetryNotice(null);
    return subscribeApiRetry(api, setRetryNotice);
  }, [api]);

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
      setRestoring(false);
      return;
    }

    let cancelled = false;
    api
      .studentGetSession(storedToken)
      .then((student) => {
        if (!cancelled) {
          setSession({ token: storedToken, student });
        }
      })
      .catch(() => {
        if (!cancelled) {
          window.localStorage.removeItem(STUDENT_SESSION_TOKEN_KEY);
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

  const handleLogin = async (studentCode: string, password: string) => {
    const result = await withLoadingPopup('กำลังเข้าสู่ระบบ...', () =>
      api.studentLogin({ studentCode, password }),
    );
    setShowChangePassword(false);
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

  const clearLocalSession = useCallback(() => {
    window.localStorage.removeItem(STUDENT_SESSION_TOKEN_KEY);
    setShowChangePassword(false);
    setSession(null);
  }, []);

  const handleLogout = async () => {
    const confirmed = await confirmDialog(
      'ต้องการออกจากระบบใช่หรือไม่?',
      'คุณจะถูกนำกลับไปยังหน้าเข้าสู่ระบบพอร์ทัลนักเรียน',
      'ยืนยันออกจากระบบ',
    );
    if (!confirmed) {
      return;
    }
    clearLocalSession();
    showSuccessToast('ออกจากระบบเรียบร้อยแล้ว');
  };

  const retryBanner = retryNotice ? (
    <div
      className="student-retry-banner no-print"
      role="status"
      aria-live="polite"
    >
      มีผู้ใช้งานพร้อมกันจำนวนมากหรือเครือข่ายขัดข้องชั่วคราว
      ระบบกำลังลองเชื่อมต่อใหม่อัตโนมัติ (ครั้งที่ {retryNotice.attempt}/
      {retryNotice.maxRetries}) กรุณารอสักครู่...
    </div>
  ) : null;

  if (restoring) {
    return (
      <>
        {retryBanner}
        <main className="auth-layout">
          <p>กำลังตรวจสอบเซสชัน...</p>
        </main>
      </>
    );
  }

  if (!session) {
    return (
      <>
        {retryBanner}
        <StudentLoginPage schoolProfile={schoolProfile} onLogin={handleLogin} />
      </>
    );
  }

  if (session.student.scope === 'must_change_password') {
    return (
      <>
        {retryBanner}
        <StudentForcePasswordChangeView
          schoolProfile={schoolProfile}
          student={session.student}
          onSubmit={handleFirstPasswordChange}
          onCancel={clearLocalSession}
        />
      </>
    );
  }

  const { student } = session;

  return (
    <div className="student-portal-shell">
      {retryBanner}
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
            onSessionExpired={clearLocalSession}
          />
        )}
      </main>
    </div>
  );
}
