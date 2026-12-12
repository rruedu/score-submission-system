import { useState } from 'react';
import type { ApiClient, AuthenticatedAccount } from '@shared/index.js';
import { ChangePasswordForm } from './ChangePasswordForm.js';
import { AdminDashboardView } from './admin/AdminDashboardView.js';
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
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

type AdminSection =
  | 'home'
  | 'teachers'
  | 'terms'
  | 'students'
  | 'dashboard'
  | 'password';

type TeacherSection = 'home' | 'assignments' | 'scores' | 'reports' | 'password';

const ADMIN_NAV: readonly { id: AdminSection; label: string }[] = [
  { id: 'teachers', label: 'จัดการบัญชีครู' },
  { id: 'terms', label: 'ภาคเรียนและช่วงคะแนน' },
  { id: 'students', label: 'ทะเบียนนักเรียนกลาง' },
  { id: 'dashboard', label: 'แดชบอร์ดและส่งออกข้อมูล' },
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

  const navigateTo = (nextSection: string) => {
    if (
      activeSection === 'scores' &&
      nextSection !== 'scores' &&
      hasUnsavedGridChanges &&
      !window.confirm('มีการแก้ไขคะแนนที่ยังไม่บันทึก ต้องการออกจากหน้านี้หรือไม่?')
    ) {
      return;
    }
    setActiveSection(nextSection);
  };

  const renderContent = () => {
    if (activeSection === 'password') {
      return (
        <ChangePasswordForm
          onSubmit={onChangePassword}
          onCancel={() => navigateTo('home')}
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
          onGoToTerms={() => navigateTo('terms')}
        />
      );
    }
    if (account.role === 'admin' && activeSection === 'dashboard') {
      return (
        <AdminDashboardView
          api={api}
          token={token}
          onGoToTerms={() => navigateTo('terms')}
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
            navigateTo('scores');
          }}
          onOpenReport={(assignmentId) => {
            setSelectedAssignmentId(assignmentId);
            navigateTo('reports');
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
          <strong>ระบบส่งผลคะแนน</strong>
        </div>
        <div className="account-controls">
          <span className="badge">{roleLabel}</span>
          <span>{account.fullName}</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              navigateTo(activeSection === 'password' ? 'home' : 'password')
            }
          >
            เปลี่ยนรหัสผ่าน
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void onLogout()}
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
                  onClick={() => navigateTo(item.id)}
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
