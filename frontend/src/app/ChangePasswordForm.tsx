import { useState, type FormEvent } from 'react';
import { isSessionInvalidError } from '../api/sessionGuard.js';
import { showErrorModal, showSuccessToast } from '../utils/popup.js';
import { getErrorMessage } from './errors.js';

interface ChangePasswordFormProps {
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
  onCancel: () => void;
}

export function ChangePasswordForm({
  onSubmit,
  onCancel,
}: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (newPassword !== confirmPassword) {
      const mismatch = 'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน';
      setErrorMessage(mismatch);
      await showErrorModal(mismatch);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(currentPassword, newPassword);
      const okMsg = 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว';
      setSuccessMessage(okMsg);
      showSuccessToast(okMsg);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      const msg = getErrorMessage(error, 'ไม่สามารถเปลี่ยนรหัสผ่านได้ กรุณาลองใหม่');
      setErrorMessage(msg);
      if (!isSessionInvalidError(error)) {
        await showErrorModal(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card" aria-labelledby="change-password-heading">
      <h2 id="change-password-heading">เปลี่ยนรหัสผ่าน</h2>

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div className="alert alert-success" role="status">
          {successMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="stack">
        <label className="field">
          <span>รหัสผ่านปัจจุบัน</span>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <label className="field">
          <span>รหัสผ่านใหม่</span>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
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
            required
          />
        </label>

        <div className="row-actions">
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
          </button>
          <button type="button" className="btn-secondary" onClick={onCancel}>
            กลับหน้าหลัก
          </button>
        </div>
      </form>
    </section>
  );
}
