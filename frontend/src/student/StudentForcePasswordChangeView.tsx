import { useState, type FormEvent } from 'react';
import {
  STUDENT_AUTH_LIMITS,
  type AuthenticatedStudent,
  type SchoolProfile,
} from '@shared/index.js';
import { getErrorMessage } from '../app/errors.js';
import { BrandLogoBadge } from '../app/SchoolBrandHeader.js';
import { showErrorModal } from '../utils/popup.js';

interface StudentForcePasswordChangeViewProps {
  schoolProfile: SchoolProfile;
  student: AuthenticatedStudent;
  onSubmit: (newPassword: string) => Promise<void>;
  onCancel: () => void;
}

export function StudentForcePasswordChangeView({
  schoolProfile,
  student,
  onSubmit,
  onCancel,
}: StudentForcePasswordChangeViewProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword !== confirmPassword) {
      const mismatch = 'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน';
      setErrorMessage(mismatch);
      await showErrorModal(mismatch);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(newPassword);
    } catch (error) {
      const msg = getErrorMessage(
        error,
        'ไม่สามารถตั้งรหัสผ่านใหม่ได้ กรุณาลองใหม่',
      );
      setErrorMessage(msg);
      await showErrorModal(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-layout">
      <section
        className="card auth-card"
        aria-labelledby="force-password-heading"
      >
        <div className="school-auth-header">
          <div className="brand-logo-box brand-logo-box-lg bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} size="lg" />
          </div>
          {schoolProfile.schoolName && (
            <div className="school-name-title">{schoolProfile.schoolName}</div>
          )}
        </div>

        <h1 id="force-password-heading" className="auth-heading">
          ตั้งรหัสผ่านใหม่
        </h1>
        <p className="subtitle auth-subtitle">
          {student.fullName} (รหัส {student.studentCode}) —
          กรุณาตั้งรหัสผ่านส่วนตัวก่อนเข้าดูผลคะแนน (อย่างน้อย{' '}
          {STUDENT_AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร
          และต้องไม่ซ้ำกับรหัสนักเรียน)
        </p>

        {errorMessage && (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack">
          <label className="field">
            <span>รหัสผ่านใหม่</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="อย่างน้อย 6 ตัวอักษร"
              required
            />
          </label>

          <label className="field">
            <span>ยืนยันรหัสผ่านใหม่</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
              required
            />
          </label>

          <button
            type="submit"
            className="btn-primary btn-block"
            disabled={submitting}
          >
            {submitting ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
          </button>

          <button
            type="button"
            className="btn-secondary btn-block"
            onClick={onCancel}
            disabled={submitting}
          >
            กลับหน้าเข้าสู่ระบบ
          </button>
        </form>
      </section>
    </main>
  );
}
