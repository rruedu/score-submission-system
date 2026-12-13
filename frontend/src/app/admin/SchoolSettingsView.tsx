import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type SchoolProfile,
} from '@shared/index.js';
import { resizeLogoImageToDataUrl } from '../../utils/imageResize.js';
import {
  runWithPopup,
  showErrorModal,
} from '../../utils/popup.js';
import { getErrorMessage } from '../errors.js';

interface SchoolSettingsViewProps {
  api: ApiClient;
  token: string;
  schoolProfile: SchoolProfile;
  onProfileUpdated: (profile: SchoolProfile) => void;
}

export function SchoolSettingsView({
  api,
  token,
  schoolProfile,
  onProfileUpdated,
}: SchoolSettingsViewProps) {
  const [schoolName, setSchoolName] = useState(schoolProfile.schoolName);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(
    schoolProfile.logoDataUrl,
  );
  const [directorName, setDirectorName] = useState(schoolProfile.directorName);
  const [directorTitle, setDirectorTitle] = useState(
    schoolProfile.directorTitle || DEFAULT_DIRECTOR_TITLE,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setSchoolName(schoolProfile.schoolName);
    setLogoDataUrl(schoolProfile.logoDataUrl);
    setDirectorName(schoolProfile.directorName);
    setDirectorTitle(schoolProfile.directorTitle || DEFAULT_DIRECTOR_TITLE);
  }, [schoolProfile]);

  const handleLogoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setErrorMessage(null);
    try {
      const resized = await resizeLogoImageToDataUrl(file);
      setLogoDataUrl(resized);
    } catch (error) {
      const msg = getErrorMessage(error, 'ไม่สามารถประมวลผลรูปโลโก้ได้');
      setErrorMessage(msg);
      await showErrorModal(msg);
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังบันทึกข้อมูลโรงเรียน...',
      successTitle: 'บันทึกข้อมูลโรงเรียนเรียบร้อยแล้ว',
      errorFallback: 'บันทึกข้อมูลโรงเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      task: () =>
        api.updateSchoolProfile({
          token,
          schoolName,
          logoDataUrl,
          directorName,
          directorTitle,
        }),
    });
    if (updated) {
      onProfileUpdated(updated);
    }
  };

  return (
    <section className="card">
      <h2>ตั้งค่าโรงเรียน</h2>
      <p className="subtitle">
        โลโก้ ชื่อโรงเรียน และข้อมูลผู้อำนวยการจะแสดงบนหน้าเข้าสู่ระบบ แถบด้านบน หัวรายงานคะแนน และส่วนลงนามในใบแจ้งผลคะแนนรายบุคคล
      </p>

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSave} className="stack">
        <label className="field">
          <span>ชื่อโรงเรียน</span>
          <input
            type="text"
            placeholder="เช่น โรงเรียนรัฐราษฎร์อุปถัมภ์"
            value={schoolName}
            onChange={(e) => setSchoolName(e.target.value)}
          />
        </label>

        <div className="grid-form">
          <label className="field">
            <span>ชื่อผู้อำนวยการโรงเรียน</span>
            <input
              type="text"
              placeholder="เช่น นายสมชาย ใจดี (เว้นว่างได้หากต้องการเขียนมือ)"
              value={directorName}
              onChange={(e) => setDirectorName(e.target.value)}
            />
          </label>
          <label className="field">
            <span>ตำแหน่งผู้ลงนาม</span>
            <input
              type="text"
              placeholder={DEFAULT_DIRECTOR_TITLE}
              value={directorTitle}
              onChange={(e) => setDirectorTitle(e.target.value)}
            />
          </label>
        </div>

        <div className="subcard">
          <div className="row-between">
            <label className="field">
              <span>อัปโหลดรูปโลโก้โรงเรียน</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                onChange={handleLogoUpload}
              />
            </label>

            {logoDataUrl && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setLogoDataUrl(null)}
              >
                ลบรูปโลโก้
              </button>
            )}
          </div>

          <div style={{ marginTop: '0.75rem' }}>
            {logoDataUrl ? (
              <img
                src={logoDataUrl}
                alt="ตัวอย่างโลโก้โรงเรียน"
                className="school-logo-preview"
              />
            ) : (
              <p className="subtitle">ยังไม่ได้ตั้งค่ารูปโลโก้โรงเรียน</p>
            )}
          </div>
        </div>

        <div className="row-actions">
          <button type="submit" className="btn-primary">
            บันทึกข้อมูลโรงเรียน
          </button>
        </div>
      </form>
    </section>
  );
}
