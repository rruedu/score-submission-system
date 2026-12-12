import type { SchoolProfile } from '@shared/index.js';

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
