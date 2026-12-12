import { useState } from 'react';
import type {
  ApiClient,
  AuthenticatedAccount,
  SchoolProfile,
} from '@shared/index.js';
import { confirmDialog } from '../utils/popup.js';
import { ChangePasswordForm } from './ChangePasswordForm.js';
import { SchoolLogoImg } from './SchoolBrandHeader.js';
import { AdminDashboardView } from './admin/AdminDashboardView.js';
import { SchoolSettingsView } from './admin/SchoolSettingsView.js';
import { StudentRosterView } from './admin/StudentRosterView.js';
import { TeacherAccountsView } from './admin/TeacherAccountsView.js';
import { TermsAndPeriodsView } from './admin/TermsAndPeriodsView.js';
import { ScoreEntryGridView } from './teacher/ScoreEntryGridView.js';
import { ScoreReportView } from './teacher/ScoreReportView.js';
import { TeacherAssignmentsView } from './teacher/TeacherAssignmentsView.js';

interface DashboardShellProps {
  api: ApiClient;
  token: string;
  account: AuthenticatedAccount;
  schoolProfile: SchoolProfile;
  onSchoolProfileUpdated: (profile: SchoolProfile) => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

type AdminSection =
  | 'home'
  | 'teachers'
  | 'terms'
  | 'students'
  | 'dashboard'
  | 'school'
  | 'password';

type TeacherSection = 'home' | 'assignments' | 'scores' | 'reports' | 'password';

const ADMIN_NAV: readonly { id: AdminSection; label: string }[] = [
  { id: 'teachers', label: 'จัดการบัญชีครู' },
  { id: 'terms', label: 'ภาคเรียนและช่วงคะแนน' },
  { id: 'students', label: 'ทะเบียนนักเรียนกลาง' },
  { id: 'dashboard', label: 'แดชบอร์ดและส่งออกข้อมูล' },
  { id: 'school', label: 'ตั้งค่าโรงเรียน' },
];

const TEACHER_NAV: readonly { id: TeacherSection; label: string }[] = [
  { id: 'assignments', label: 'รายวิชาที่สอน' },
  { id: 'scores', label: 'กรอกและนำเข้าคะแนน' },
  { id: 'reports', label: 'พิมพ์รายงานคะแนน' },
];

export function DashboardShell({
  api,
  token,
  account,
  schoolProfile,
  onSchoolProfileUpdated,
  onChangePassword,
  onLogout,
}: DashboardShellProps) {
  const [activeSection, setActiveSection] = useState<string>('home');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | undefined
  >(undefined);
  const [hasUnsavedGridChanges, setHasUnsavedGridChanges] = useState(false);
  const navItems = account.role === 'admin' ? ADMIN_NAV : TEACHER_NAV;
  const roleLabel = account.role === 'admin' ? 'แอดมิน' : 'ครู';

  const confirmLeaveIfUnsaved = async () => {
    if (activeSection !== 'scores' || !hasUnsavedGridChanges) {
      return true;
    }
    return confirmDialog(
      'มีการแก้ไขคะแนนที่ยังไม่บันทึก',
      'ต้องการออกจากหน้านี้โดยไม่บันทึกหรือไม่?',
      'ออกจากหน้านี้',
    );
  };

  const navigateTo = async (nextSection: string) => {
    if (nextSection !== 'scores' && !(await confirmLeaveIfUnsaved())) {
      return;
    }
    setActiveSection(nextSection);
  };

  const handleLogoutClick = async () => {
    if (!(await confirmLeaveIfUnsaved())) {
      return;
    }
    await onLogout();
  };

  const renderContent = () => {
    if (activeSection === 'password') {
      return (
        <ChangePasswordForm
          onSubmit={onChangePassword}
          onCancel={() => void navigateTo('home')}
        />
      );
    }

    if (account.role === 'admin' && activeSection === 'teachers') {
      return <TeacherAccountsView api={api} token={token} />;
    }
    if (account.role === 'admin' && activeSection === 'terms') {
      return <TermsAndPeriodsView api={api} token={token} />;
    }
    if (account.role === 'admin' && activeSection === 'students') {
      return (
        <StudentRosterView
          api={api}
          token={token}
          onGoToTerms={() => void navigateTo('terms')}
        />
      );
    }
    if (account.role === 'admin' && activeSection === 'dashboard') {
      return (
        <AdminDashboardView
          api={api}
          token={token}
          onGoToTerms={() => void navigateTo('terms')}
        />
      );
    }
    if (account.role === 'admin' && activeSection === 'school') {
      return (
        <SchoolSettingsView
          api={api}
          token={token}
          schoolProfile={schoolProfile}
          onProfileUpdated={onSchoolProfileUpdated}
        />
      );
    }
    if (account.role === 'teacher' && activeSection === 'assignments') {
      return (
        <TeacherAssignmentsView
          api={api}
          token={token}
          onOpenScoreGrid={(assignmentId) => {
            setSelectedAssignmentId(assignmentId);
            void navigateTo('scores');
          }}
          onOpenReport={(assignmentId) => {
            setSelectedAssignmentId(assignmentId);
            void navigateTo('reports');
          }}
        />
      );
    }
    if (account.role === 'teacher' && activeSection === 'scores') {
      return (
        <ScoreEntryGridView
          api={api}
          token={token}
          initialAssignmentId={selectedAssignmentId}
          onDirtyChange={setHasUnsavedGridChanges}
        />
      );
    }
    if (account.role === 'teacher' && activeSection === 'reports') {
      return (
        <ScoreReportView
          api={api}
          token={token}
          initialAssignmentId={selectedAssignmentId}
          schoolProfile={schoolProfile}
        />
      );
    }

    return (
      <section className="card">
        <h1>ยินดีต้อนรับ, {account.fullName}</h1>
        <p className="subtitle">
          สิทธิ์การใช้งานปัจจุบัน: {roleLabel} (@{account.username})
        </p>
      </section>
    );
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <SchoolLogoImg
            logoDataUrl={schoolProfile.logoDataUrl}
            className="school-logo-sm"
          />
          <div>
            <strong>ระบบส่งผลคะแนน</strong>
            {schoolProfile.schoolName && (
              <div className="topbar-school-name">{schoolProfile.schoolName}</div>
            )}
          </div>
        </div>
        <div className="account-controls">
          <span className="badge">{roleLabel}</span>
          <span>{account.fullName}</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              void navigateTo(
                activeSection === 'password' ? 'home' : 'password',
              )
            }
          >
            เปลี่ยนรหัสผ่าน
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleLogoutClick()}
          >
            ออกจากระบบ
          </button>
        </div>
      </header>

      <div className="workspace">
        <nav aria-label="เมนูหลัก" className="sidebar">
          <ul className="nav-list">
            {navItems.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={
                    activeSection === item.id ? 'nav-item nav-item-active' : 'nav-item'
                  }
                  onClick={() => void navigateTo(item.id)}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <main className="content">{renderContent()}</main>
      </div>
    </div>
  );
}
