import { useState } from 'react';
import type { ApiClient, AuthenticatedStudent } from '@shared/index.js';
import { PortalFrame } from '../app/AuthCardFrame.js';
import { ChangePasswordForm } from '../app/ChangePasswordForm.js';
import { BrandLogoBadge } from '../app/SchoolBrandHeader.js';
import { SessionRestoreErrorView } from '../app/SessionRestoreErrorView.js';
import { SYSTEM_DEVELOPER_CREDIT } from '../app/SystemDeveloperCredit.js';
import { usePortalSession } from '../app/usePortalSession.js';
import {
  confirmDialog,
  showSuccessToast,
  withLoadingPopup,
} from '../utils/popup.js';
import { StudentForcePasswordChangeView } from './StudentForcePasswordChangeView.js';
import { StudentLoginPage } from './StudentLoginPage.js';
import { StudentScoreView } from './StudentScoreView.js';

export const STUDENT_SESSION_TOKEN_KEY = 'score_system_student_session_token';

const restoreStudentSession = (api: ApiClient, token: string) =>
  api.studentGetSession(token);

interface StudentPortalAppProps {
  api: ApiClient;
}

export function StudentPortalApp({ api: rawApi }: StudentPortalAppProps) {
  const [showChangePassword, setShowChangePassword] = useState(false);

  const portal = usePortalSession<AuthenticatedStudent>({
    rawApi,
    storageKey: STUDENT_SESSION_TOKEN_KEY,
    restoreSession: restoreStudentSession,
    defaultExpiredMessage: 'เซสชันนักเรียนหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    onClearSession: () => {
      setShowChangePassword(false);
    },
  });

  const handleLogin = async (studentCode: string, password: string) => {
    const result = await withLoadingPopup('กำลังเข้าสู่ระบบ...', () =>
      portal.api.studentLogin({ studentCode, password }),
    );
    setShowChangePassword(false);
    const persist = result.student.scope === 'active';
    portal.establishSession(result.token, result.student, { persist });
    if (persist) {
      showSuccessToast('เข้าสู่ระบบเรียบร้อยแล้ว');
    }
  };

  const applyPasswordChange = async (
    newPassword: string,
    currentPassword?: string,
  ) => {
    if (!portal.session) {
      return;
    }
    const updated = await withLoadingPopup('กำลังบันทึกรหัสผ่านใหม่...', () =>
      portal.api.studentChangePassword({
        token: portal.session!.token,
        currentPassword,
        newPassword,
      }),
    );
    portal.establishSession(updated.token, updated.student, { persist: true });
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
    portal.clearSession(null);
    showSuccessToast('ออกจากระบบเรียบร้อยแล้ว');
  };

  if (portal.restoring) {
    return (
      <PortalFrame retryNotice={portal.retryNotice}>
        <main className="auth-layout">
          <p>กำลังตรวจสอบเซสชัน...</p>
        </main>
      </PortalFrame>
    );
  }

  if (!portal.session && portal.restoreError) {
    return (
      <PortalFrame retryNotice={portal.retryNotice}>
        <SessionRestoreErrorView
          schoolProfile={portal.schoolProfile}
          title="พอร์ทัลนักเรียน"
          versionLabel="นักเรียน"
          message={portal.restoreError}
          onRetry={portal.retryRestore}
          onSignOut={() => portal.clearSession(null)}
        />
      </PortalFrame>
    );
  }

  if (!portal.session) {
    return (
      <PortalFrame retryNotice={portal.retryNotice}>
        <StudentLoginPage
          schoolProfile={portal.schoolProfile}
          notice={portal.loginNotice}
          onLogin={handleLogin}
        />
      </PortalFrame>
    );
  }

  const student = portal.session.principal;

  if (student.scope === 'must_change_password') {
    return (
      <PortalFrame retryNotice={portal.retryNotice}>
        <StudentForcePasswordChangeView
          schoolProfile={portal.schoolProfile}
          student={student}
          onSubmit={handleFirstPasswordChange}
          onCancel={() => portal.clearSession(null)}
        />
      </PortalFrame>
    );
  }

  return (
    <PortalFrame
      retryNotice={portal.retryNotice}
      className="student-portal-shell"
    >
      <header className="student-topbar no-print">
        <div className="student-topbar-brand">
          <div className="brand-logo-box bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={portal.schoolProfile.logoDataUrl} />
          </div>
          <div>
            <div className="brand-title-row">
              <strong className="brand-title text-gradient-flow">
                พอร์ทัลนักเรียน
              </strong>
            </div>
            {portal.schoolProfile.schoolName && (
              <div className="sidebar-school-sub">
                {portal.schoolProfile.schoolName}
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
            api={portal.api}
            token={portal.session.token}
            initialStudent={student}
            schoolProfile={portal.schoolProfile}
          />
        )}
      </main>

      <footer className="app-footer no-print">
        {SYSTEM_DEVELOPER_CREDIT}
      </footer>
    </PortalFrame>
  );
}
