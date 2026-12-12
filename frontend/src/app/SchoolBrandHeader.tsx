import type { SchoolProfile } from '@shared/index.js';
import { GraduationCapIcon } from './Icons.js';

interface SchoolLogoImgProps {
  logoDataUrl: string | null;
  className: string;
}

/** Shared school logo image element preserving uniform alt text and conditional rendering. */
export function SchoolLogoImg({ logoDataUrl, className }: SchoolLogoImgProps) {
  if (!logoDataUrl) {
    return null;
  }
  return <img src={logoDataUrl} alt="โลโก้โรงเรียน" className={className} />;
}

interface BrandLogoBadgeProps {
  logoDataUrl: string | null;
  size?: 'md' | 'lg';
}

/** Shared gradient brand emblem showing uploaded School Logo or graduation-cap icon fallback. */
export function BrandLogoBadge({
  logoDataUrl,
  size = 'md',
}: BrandLogoBadgeProps) {
  if (logoDataUrl) {
    return <SchoolLogoImg logoDataUrl={logoDataUrl} className="brand-logo-img" />;
  }
  return <GraduationCapIcon className={size === 'lg' ? 'ui-icon-lg' : 'ui-icon'} />;
}

interface SchoolBrandBlockProps {
  schoolProfile: SchoolProfile;
  containerClassName: string;
  logoClassName: string;
  nameClassName?: string;
}

/** Shared school logo + name header block used on LoginPage and printable Score Reports. */
export function SchoolBrandBlock({
  schoolProfile,
  containerClassName,
  logoClassName,
  nameClassName,
}: SchoolBrandBlockProps) {
  if (!schoolProfile.logoDataUrl && !schoolProfile.schoolName) {
    return null;
  }
  return (
    <div className={containerClassName}>
      <SchoolLogoImg
        logoDataUrl={schoolProfile.logoDataUrl}
        className={logoClassName}
      />
      {schoolProfile.schoolName && (
        <div className={nameClassName}>{schoolProfile.schoolName}</div>
      )}
    </div>
  );
}
