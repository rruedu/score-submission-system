import type { SchoolProfile } from '@shared/index.js';
import { BrandLogoBadge } from './SchoolBrandHeader.js';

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
    <main className="auth-layout">
      <section className="card auth-card" aria-labelledby="restore-error-heading">
        <div className="school-auth-header">
          <div className="brand-logo-box brand-logo-box-lg bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} size="lg" />
          </div>
          <div className="brand-title-row">
            <span className="brand-title text-gradient-flow">SCORE FLOW</span>
            <span className="brand-version">{versionLabel}</span>
          </div>
          {schoolProfile.schoolName && (
            <div className="school-name-title">{schoolProfile.schoolName}</div>
          )}
        </div>
        <h1 id="restore-error-heading" className="auth-heading">
          {title}
        </h1>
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
      </section>
    </main>
  );
}
