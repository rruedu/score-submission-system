import { useEffect, useState, type ComponentType, type SVGProps } from 'react';
import type {
  ApiClient,
  AuthenticatedAccount,
  SchoolProfile,
} from '@shared/index.js';
import { confirmDialog } from '../utils/popup.js';
import { ChangePasswordForm } from './ChangePasswordForm.js';
import { HomeOverviewView } from './HomeOverviewView.js';
import {
  BookOpenIcon,
  BuildingSchoolIcon,
  CalendarCheckIcon,
  CameraIcon,
  ChartPieIcon,
  CloseIcon,
  DashboardIcon,
  GridEditIcon,
  KeyIcon,
  LogoutIcon,
  MenuIcon,
  PrinterIcon,
  SignatureIcon,
  StudentsIcon,
  UsersGearIcon,
} from './Icons.js';
import { BrandLogoBadge } from './SchoolBrandHeader.js';
import { SYSTEM_DEVELOPER_CREDIT } from './SystemDeveloperCredit.js';
import { AdminDashboardView } from './admin/AdminDashboardView.js';
import { SchoolSettingsView } from './admin/SchoolSettingsView.js';
import { StudentRosterView } from './admin/StudentRosterView.js';
import { TeacherAccountsView } from './admin/TeacherAccountsView.js';
import { TermsAndPeriodsView } from './admin/TermsAndPeriodsView.js';
import { MySignatureView } from './teacher/MySignatureView.js';
import { ScoreEntryGridView } from './teacher/ScoreEntryGridView.js';
import {
  ScoreReportView,
  type ScoreReportTab,
} from './teacher/ScoreReportView.js';
import { StudentPasswordResetView } from './teacher/StudentPasswordResetView.js';
import { TeacherAssignmentsView } from './teacher/TeacherAssignmentsView.js';

interface DashboardShellProps {
  api: ApiClient;
  token: string;
  account: AuthenticatedAccount;
  schoolProfile: SchoolProfile;
  onSchoolProfileUpdated: (profile: SchoolProfile) => void;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onUnsavedGridChangesChange?: (hasUnsaved: boolean) => void;
  sessionExpiredMessage?: string | null;
  onReturnToLogin?: () => void;
}

type AdminSection =
  | 'home'
  | 'teachers'
  | 'terms'
  | 'students'
  | 'dashboard'
  | 'reports'
  | 'school'
  | 'password';

type TeacherSection =
  | 'home'
  | 'assignments'
  | 'scores'
  | 'reports'
  | 'student-passwords'
  | 'signature'
  | 'password';

export type DashboardSection = AdminSection | TeacherSection;

interface NavEntry {
  id: DashboardSection;
  label: string;
  iconClass: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const ADMIN_NAV: readonly NavEntry[] = [
  { id: 'home', label: 'ภาพรวมระบบ', iconClass: 'nav-icon-purple', Icon: DashboardIcon },
  { id: 'teachers', label: 'จัดการบัญชีครู', iconClass: 'nav-icon-indigo', Icon: UsersGearIcon },
  { id: 'terms', label: 'ภาคเรียนและช่วงคะแนน', iconClass: 'nav-icon-pink', Icon: CalendarCheckIcon },
  { id: 'students', label: 'ทะเบียนนักเรียนกลาง', iconClass: 'nav-icon-violet', Icon: StudentsIcon },
  { id: 'dashboard', label: 'แดชบอร์ดและส่งออกข้อมูล', iconClass: 'nav-icon-emerald', Icon: ChartPieIcon },
  { id: 'reports', label: 'พิมพ์รายงานคะแนน', iconClass: 'nav-icon-emerald', Icon: PrinterIcon },
  { id: 'school', label: 'ตั้งค่าโรงเรียน', iconClass: 'nav-icon-amber', Icon: BuildingSchoolIcon },
];

const TEACHER_NAV: readonly NavEntry[] = [
  { id: 'home', label: 'ภาพรวมระบบ', iconClass: 'nav-icon-purple', Icon: DashboardIcon },
  { id: 'assignments', label: 'รายวิชาที่สอน', iconClass: 'nav-icon-indigo', Icon: BookOpenIcon },
  { id: 'scores', label: 'กรอกและนำเข้าคะแนน', iconClass: 'nav-icon-pink', Icon: GridEditIcon },
  { id: 'reports', label: 'พิมพ์รายงานคะแนน', iconClass: 'nav-icon-emerald', Icon: PrinterIcon },
  { id: 'student-passwords', label: 'รีเซ็ตรหัสผ่านนักเรียน', iconClass: 'nav-icon-violet', Icon: KeyIcon },
  { id: 'signature', label: 'ลายเซ็นของฉัน', iconClass: 'nav-icon-amber', Icon: SignatureIcon },
];

export function DashboardShell({
  api,
  token,
  account,
  schoolProfile,
  onSchoolProfileUpdated,
  onChangePassword,
  onLogout,
  onUnsavedGridChangesChange,
  sessionExpiredMessage,
  onReturnToLogin,
}: DashboardShellProps) {
  const [activeSection, setActiveSection] = useState<DashboardSection>('home');
  const [reportTab, setReportTab] = useState<ScoreReportTab>('student');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | undefined
  >(undefined);
  const [hasUnsavedGridChanges, setHasUnsavedGridChanges] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isAdmin = account.role === 'admin';
  const navItems = isAdmin ? ADMIN_NAV : TEACHER_NAV;
  const roleLabel = isAdmin ? 'แอดมิน' : 'ครู';
  const currentSectionLabel =
    activeSection === 'password'
      ? 'เปลี่ยนรหัสผ่าน'
      : (navItems.find((item) => item.id === activeSection)?.label ?? 'ภาพรวมระบบ');

  const isUnsavedOnScores = activeSection === 'scores' && hasUnsavedGridChanges;

  useEffect(() => {
    onUnsavedGridChangesChange?.(isUnsavedOnScores);
    return () => {
      onUnsavedGridChangesChange?.(false);
    };
  }, [isUnsavedOnScores, onUnsavedGridChangesChange]);

  useEffect(() => {
    if (!mobileNavOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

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

  const navigateTo = async (
    nextSection: DashboardSection,
    options?: { reportTab?: ScoreReportTab },
  ) => {
    if (nextSection !== 'scores' && !(await confirmLeaveIfUnsaved())) {
      return;
    }
    if (nextSection === 'reports') {
      setReportTab(options?.reportTab ?? 'student');
    }
    setActiveSection(nextSection);
    setMobileNavOpen(false);
  };

  const handleLogoutClick = async () => {
    const hasUnsaved = activeSection === 'scores' && hasUnsavedGridChanges;
    const confirmed = await confirmDialog(
      'ต้องการออกจากระบบใช่หรือไม่?',
      hasUnsaved
        ? 'มีการแก้ไขคะแนนที่ยังไม่บันทึก หากออกจากระบบข้อมูลที่ยังไม่บันทึกจะหายไป'
        : undefined,
      'ยืนยันออกจากระบบ',
    );
    if (!confirmed) {
      return;
    }
    setMobileNavOpen(false);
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
            void navigateTo('reports', { reportTab: 'subject' });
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
    if (activeSection === 'reports') {
      return (
        <ScoreReportView
          api={api}
          token={token}
          role={account.role}
          initialTab={reportTab}
          initialAssignmentId={selectedAssignmentId}
          schoolProfile={schoolProfile}
        />
      );
    }
    if (account.role === 'teacher' && activeSection === 'student-passwords') {
      return <StudentPasswordResetView api={api} token={token} />;
    }
    if (account.role === 'teacher' && activeSection === 'signature') {
      return <MySignatureView api={api} token={token} account={account} />;
    }

    return (
      <HomeOverviewView
        api={api}
        token={token}
        account={account}
        schoolProfile={schoolProfile}
        onNavigate={(section) => void navigateTo(section)}
      />
    );
  };

  return (
    <div className="app-shell">
      {mobileNavOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside
        id="app-sidebar"
        className={mobileNavOpen ? 'app-sidebar app-sidebar-open' : 'app-sidebar'}
      >
        <div className="sidebar-brand">
          <div className="sidebar-brand-main">
            <div className="brand-logo-wrap">
              <button
                type="button"
                className="brand-logo-box bg-gradient-flow"
                onClick={() => void navigateTo('home')}
                aria-label="กลับหน้าภาพรวมระบบ"
              >
                <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="brand-camera-btn"
                  title="เปลี่ยนโลโก้โรงเรียน"
                  aria-label="เปลี่ยนโลโก้โรงเรียน"
                  onClick={() => void navigateTo('school')}
                >
                  <CameraIcon className="ui-icon-xs" />
                </button>
              )}
            </div>
            <div className="brand-text">
              <div className="brand-title-row">
                <strong className="brand-title text-gradient-flow">
                  SCORE FLOW
                </strong>
                <span className="brand-version">v2.0</span>
              </div>
              <div className="sidebar-school-sub">
                {schoolProfile.schoolName || 'ระบบส่งผลคะแนน'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-close-btn"
            aria-label="ปิดเมนู"
            onClick={() => setMobileNavOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <nav aria-label="เมนูหลัก" className="sidebar-nav">
          <p className="sidebar-section-label">เมนูหลัก</p>
          <ul className="nav-list">
            {navItems.map((item) => {
              const Icon = item.Icon;
              const isActive = activeSection === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={isActive ? 'nav-item nav-item-active' : 'nav-item'}
                    onClick={() => void navigateTo(item.id)}
                  >
                    <Icon className={`ui-icon ${item.iconClass}`} />
                    <span>{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-footer-caption">ระบบส่งผลคะแนน</div>
          <div className="sidebar-developer-credit">{SYSTEM_DEVELOPER_CREDIT}</div>
        </div>
      </aside>

      <div className="app-main-wrapper">
        <header className="app-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-toggle-btn"
              aria-label="เปิดเมนู"
              aria-expanded={mobileNavOpen}
              aria-controls="app-sidebar"
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              <MenuIcon />
            </button>
            <div className="topbar-title-group">
              <span className="topbar-page-title">{currentSectionLabel}</span>
            </div>
          </div>

          <div className="account-controls">
            <span className="badge badge-role">{roleLabel}</span>
            <span className="account-name">{account.fullName}</span>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() =>
                void navigateTo(
                  activeSection === 'password' ? 'home' : 'password',
                )
              }
            >
              <KeyIcon className="ui-icon-sm" />
              <span>เปลี่ยนรหัสผ่าน</span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => void handleLogoutClick()}
            >
              <LogoutIcon className="ui-icon-sm" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </header>

        <main className="content">
          {sessionExpiredMessage && (
            <div
              className="alert alert-error no-print"
              role="alert"
              style={{
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>{sessionExpiredMessage}</strong>
                <div>
                  คุณยังมีคะแนนที่ยังไม่ได้บันทึก กรุณาจดหรือสำรองข้อมูลที่แก้ไขไว้ก่อนกดไปหน้าเข้าสู่ระบบ
                </div>
              </div>
              {onReturnToLogin && (
                <button
                  type="button"
                  className="btn-primary btn-compact"
                  onClick={onReturnToLogin}
                >
                  ไปหน้าเข้าสู่ระบบ
                </button>
              )}
            </div>
          )}
          {renderContent()}
        </main>

        <footer className="app-footer no-print">
          {SYSTEM_DEVELOPER_CREDIT}
        </footer>
      </div>
    </div>
  );
}
