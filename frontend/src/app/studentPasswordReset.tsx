import type { ApiClient, StudentPasswordStatus } from '@shared/index.js';
import { confirmDialog, runWithPopup } from '../utils/popup.js';

interface StudentPasswordStatusBadgeProps {
  status: StudentPasswordStatus;
}

export function StudentPasswordStatusBadge({
  status,
}: StudentPasswordStatusBadgeProps) {
  return (
    <span
      className={status === 'custom' ? 'badge badge-success' : 'badge badge-muted'}
    >
      {status === 'custom'
        ? 'ตั้งรหัสผ่านแล้ว'
        : 'รหัสผ่านเริ่มต้น (รหัสนักเรียน)'}
    </span>
  );
}

export async function confirmAndResetStudentPassword(options: {
  api: ApiClient;
  token: string;
  studentCode: string;
  fullName: string;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
}): Promise<boolean> {
  const { api, token, studentCode, fullName, onError, onSuccess } = options;
  const confirmed = await confirmDialog(
    `รีเซ็ตรหัสผ่านของ ${fullName} (${studentCode})?`,
    `รหัสผ่านจะถูกตั้งกลับเป็นรหัสนักเรียน (${studentCode}) ยกเลิกเซสชันเดิมทันที และนักเรียนต้องตั้งรหัสผ่านใหม่ในการเข้าสู่ระบบครั้งถัดไป`,
    'ยืนยันรีเซ็ตรหัสผ่าน',
  );
  if (!confirmed) {
    return false;
  }

  let succeeded = false;
  await runWithPopup({
    loadingTitle: 'กำลังรีเซ็ตรหัสผ่านนักเรียน...',
    successTitle: `รีเซ็ตรหัสผ่านของ ${fullName} กลับเป็นรหัสนักเรียนแล้ว`,
    errorFallback: 'รีเซ็ตรหัสผ่านนักเรียนไม่สำเร็จ',
    onError,
    onSuccess,
    task: async () => {
      await api.resetStudentPassword({ token, studentCode });
      succeeded = true;
      return true;
    },
  });
  return succeeded;
}
