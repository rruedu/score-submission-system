import { useState } from 'react';
import type { AuthenticatedAccount } from '@shared/index.js';
import { ChangePasswordForm } from './ChangePasswordForm.js';

interface DashboardShellProps {
  account: AuthenticatedAccount;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

const ADMIN_NAV = [
  'จัดการบัญชีครู',
  'ภาคเรียนและช่วงคะแนน',
  'ทะเบียนนักเรียนกลาง',
  'แดชบอร์ดและส่งออกข้อมูล',
];

const TEACHER_NAV = [
  'รายวิชาที่สอน',
  'กรอกและนำเข้าคะแนน',
  'พิมพ์รายงานคะแนน',
];

export function DashboardShell({
  account,
  onChangePassword,
  onLogout,
}: DashboardShellProps) {
  const [showChangePassword, setShowChangePassword] = useState(false);
  const navItems = account.role === 'admin' ? ADMIN_NAV : TEACHER_NAV;
  const roleLabel = account.role === 'admin' ? 'แอดมิน' : 'ครู';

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
            onClick={() => setShowChangePassword((prev) => !prev)}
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
              <li key={item}>
                <span className="nav-item">{item}</span>
              </li>
            ))}
          </ul>
        </nav>

        <main className="content">
          {showChangePassword ? (
            <ChangePasswordForm
              onSubmit={onChangePassword}
              onCancel={() => setShowChangePassword(false)}
            />
          ) : (
            <section className="card">
              <h1>ยินดีต้อนรับ, {account.fullName}</h1>
              <p className="subtitle">
                สิทธิ์การใช้งานปัจจุบัน: {roleLabel} (@{account.username})
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
