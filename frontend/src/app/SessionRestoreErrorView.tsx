import type { SchoolProfile } from '@shared/index.js';
import { AuthCardLayout } from './AuthCardFrame.js';

interface SessionRestoreErrorViewProps {
  schoolProfile: SchoolProfile;
  title: string;
  versionLabel?: string;
  message: string;
  retrying?: boolean;
  onRetry: () => void;
  onSignOut: () => void;
}

export function SessionRestoreErrorView({
  schoolProfile,
  title,
  versionLabel = 'v2.0',
  message,
  retrying = false,
  onRetry,
  onSignOut,
}: SessionRestoreErrorViewProps) {
  return (
    <AuthCardLayout
      schoolProfile={schoolProfile}
      headingId="restore-error-heading"
      heading={title}
      versionLabel={versionLabel}
    >
      <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
        {message}
      </div>
      <p className="subtitle" style={{ marginTop: 0, marginBottom: '1rem' }}>
        เซสชันของคุณยังถูกเก็บรักษาไว้ กรุณาลองเชื่อมต่อใหม่อีกครั้ง
      </p>
      <div className="stack">
        <button
          type="button"
          className="btn-primary btn-block"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? 'กำลังเชื่อมต่อใหม่...' : 'ลองเชื่อมต่อใหม่'}
        </button>
        <button
          type="button"
          className="btn-secondary btn-block"
          onClick={onSignOut}
          disabled={retrying}
        >
          ออกจากระบบ
        </button>
      </div>
    </AuthCardLayout>
  );
}
