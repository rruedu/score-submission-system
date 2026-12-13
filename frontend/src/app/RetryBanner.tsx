import type { RetryNotice } from '../api/httpApiClient.js';

interface RetryBannerProps {
  notice: RetryNotice | null;
}

export function RetryBanner({ notice }: RetryBannerProps) {
  if (!notice) {
    return null;
  }
  return (
    <div
      className="student-retry-banner no-print"
      role="status"
      aria-live="polite"
    >
      มีผู้ใช้งานพร้อมกันจำนวนมากหรือเครือข่ายขัดข้องชั่วคราว
      ระบบกำลังลองเชื่อมต่อใหม่อัตโนมัติ (ครั้งที่ {notice.attempt}/
      {notice.maxRetries}) กรุณารอสักครู่...
    </div>
  );
}
