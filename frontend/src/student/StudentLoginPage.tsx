import { useState, type FormEvent } from 'react';
import type { SchoolProfile } from '@shared/index.js';
import { getErrorMessage } from '../app/errors.js';
import { BrandLogoBadge } from '../app/SchoolBrandHeader.js';
import { showErrorModal } from '../utils/popup.js';

interface StudentLoginPageProps {
  schoolProfile: SchoolProfile;
  notice?: string | null;
  onLogin: (studentCode: string, password: string) => Promise<void>;
}

export function StudentLoginPage({
  schoolProfile,
  notice,
  onLogin,
}: StudentLoginPageProps) {
  const [studentCode, setStudentCode] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await onLogin(studentCode, password);
    } catch (error) {
      const msg = getErrorMessage(
        error,
        'ไม่สามารถเชื่อมต่อระบบได้ กรุณาลองใหม่',
      );
      setErrorMessage(msg);
      await showErrorModal(msg, 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-layout">
      <section className="card auth-card" aria-labelledby="student-login-heading">
        <div className="school-auth-header">
          <div className="brand-logo-box brand-logo-box-lg bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} size="lg" />
          </div>
          <div className="brand-title-row">
            <span className="brand-title text-gradient-flow">SCORE FLOW</span>
            <span className="brand-version">นักเรียน</span>
          </div>
          {schoolProfile.schoolName && (
            <div className="school-name-title">{schoolProfile.schoolName}</div>
          )}
        </div>

        <h1 id="student-login-heading" className="auth-heading">
          พอร์ทัลนักเรียน
        </h1>
        <p className="subtitle auth-subtitle">
          เข้าสู่ระบบด้วยรหัสนักเรียนเพื่อตรวจสอบผลคะแนน
        </p>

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
            <span>รหัสนักเรียน</span>
            <input
              type="text"
              inputMode="numeric"
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              autoComplete="username"
              placeholder="กรอกรหัสนักเรียน"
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

          <p className="subtitle" style={{ fontSize: '0.84rem', margin: 0 }}>
            เข้าสู่ระบบครั้งแรกใช้รหัสนักเรียนเป็นรหัสผ่าน
          </p>

          <button
            type="submit"
            className="btn-primary btn-block"
            disabled={submitting}
          >
            {submitting ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        <div className="auth-switch-footer">
          <a href={import.meta.env.BASE_URL} className="auth-switch-link">
            สำหรับครูและแอดมิน: เข้าสู่ระบบส่งผลคะแนน
          </a>
        </div>
      </section>
    </main>
  );
}
