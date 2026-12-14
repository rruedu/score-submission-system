import type { ReactNode } from 'react';
import type { SchoolProfile } from '@shared/index.js';
import type { RetryNotice } from '../api/httpApiClient.js';
import { RetryBanner } from './RetryBanner.js';
import { BrandLogoBadge } from './SchoolBrandHeader.js';
import { SYSTEM_DEVELOPER_CREDIT } from './SystemDeveloperCredit.js';

interface PortalFrameProps {
  retryNotice: RetryNotice | null;
  className?: string;
  children: ReactNode;
}

export function PortalFrame({
  retryNotice,
  className,
  children,
}: PortalFrameProps) {
  if (className) {
    return (
      <div className={className}>
        <RetryBanner notice={retryNotice} />
        {children}
      </div>
    );
  }
  return (
    <>
      <RetryBanner notice={retryNotice} />
      {children}
    </>
  );
}

interface AuthCardLayoutProps {
  schoolProfile: SchoolProfile;
  headingId: string;
  heading: string;
  subtitle?: ReactNode;
  versionLabel?: string;
  showBrandRow?: boolean;
  children: ReactNode;
}

export function AuthCardLayout({
  schoolProfile,
  headingId,
  heading,
  subtitle,
  versionLabel = 'v2.0',
  showBrandRow = true,
  children,
}: AuthCardLayoutProps) {
  return (
    <main className="auth-layout">
      <section className="card auth-card" aria-labelledby={headingId}>
        <div className="school-auth-header">
          <div className="brand-logo-box brand-logo-box-lg bg-gradient-flow">
            <BrandLogoBadge logoDataUrl={schoolProfile.logoDataUrl} size="lg" />
          </div>
          {showBrandRow && (
            <div className="brand-title-row">
              <span className="brand-title text-gradient-flow">SCORE FLOW</span>
              <span className="brand-version">{versionLabel}</span>
            </div>
          )}
          {schoolProfile.schoolName && (
            <div className="school-name-title">{schoolProfile.schoolName}</div>
          )}
        </div>

        <h1 id={headingId} className="auth-heading">
          {heading}
        </h1>
        {subtitle && <p className="subtitle auth-subtitle">{subtitle}</p>}

        {children}

        <p className="auth-developer-credit no-print">
          {SYSTEM_DEVELOPER_CREDIT}
        </p>
      </section>
    </main>
  );
}
