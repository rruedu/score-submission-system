import { useState, type FormEvent } from 'react';
import type { SchoolProfile } from '@shared/index.js';
import { showErrorModal } from '../utils/popup.js';
import { AuthCardLayout } from './AuthCardFrame.js';
import { getErrorMessage } from './errors.js';

interface LoginPageProps {
  schoolProfile: SchoolProfile;
  notice?: string | null;
  onLogin: (username: string, password: string) => Promise<void>;
}

export function LoginPage({ schoolProfile, notice, onLogin }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await onLogin(username, password);
    } catch (error) {
      const msg = getErrorMessage(error, 'ไม่สามารถเชื่อมต่อระบบได้ กรุณาลองใหม่');
      setErrorMessage(msg);
      await showErrorModal(msg, 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCardLayout
      schoolProfile={schoolProfile}
      headingId="login-heading"
      heading="ระบบส่งผลคะแนน"
      subtitle="เข้าสู่ระบบสำหรับครูและแอดมิน"
    >
      {notice && !errorMessage && (
        <div className="alert alert-warning" role="status">
          {notice}
        </div>
      )}

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="stack">
        <label className="field">
          <span>ชื่อผู้ใช้</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            placeholder="กรอกชื่อผู้ใช้"
            required
          />
        </label>

        <label className="field">
          <span>รหัสผ่าน</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            placeholder="กรอกรหัสผ่าน"
            required
          />
        </label>

        <button type="submit" className="btn-primary btn-block" disabled={submitting}>
          {submitting ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
        </button>
      </form>

      <div className="auth-switch-footer">
        <a
          href={`${import.meta.env.BASE_URL}student/`}
          className="auth-switch-link"
        >
          สำหรับนักเรียน: เข้าสู่พอร์ทัลนักเรียน
        </a>
      </div>
    </AuthCardLayout>
  );
}
