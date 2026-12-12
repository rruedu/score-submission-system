import { useState, type FormEvent } from 'react';
import type { SchoolProfile } from '@shared/index.js';
import { showErrorModal } from '../utils/popup.js';
import { GraduationCapIcon } from './Icons.js';
import { SchoolLogoImg } from './SchoolBrandHeader.js';
import { getErrorMessage } from './errors.js';

interface LoginPageProps {
  schoolProfile: SchoolProfile;
  onLogin: (username: string, password: string) => Promise<void>;
}

export function LoginPage({ schoolProfile, onLogin }: LoginPageProps) {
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
    <main className="auth-layout">
      <section className="card auth-card" aria-labelledby="login-heading">
        <div className="school-auth-header">
          <div className="brand-logo-box brand-logo-box-lg bg-gradient-flow">
            {schoolProfile.logoDataUrl ? (
              <SchoolLogoImg
                logoDataUrl={schoolProfile.logoDataUrl}
                className="brand-logo-img"
              />
            ) : (
              <GraduationCapIcon className="ui-icon-lg" />
            )}
          </div>
          <div className="brand-title-row">
            <span className="brand-title text-gradient-flow">SCORE FLOW</span>
            <span className="brand-version">v2.0</span>
          </div>
          {schoolProfile.schoolName && (
            <div className="school-name-title">{schoolProfile.schoolName}</div>
          )}
        </div>

        <h1 id="login-heading" className="auth-heading">
          ระบบส่งผลคะแนน
        </h1>
        <p className="subtitle auth-subtitle">เข้าสู่ระบบสำหรับครูและแอดมิน</p>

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
      </section>
    </main>
  );
}
