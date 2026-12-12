import {
  ApiError,
  SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
  type SchoolProfile,
  type UpdateSchoolProfileInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  type ServiceContext,
} from './context.js';
import { SHEET_HEADERS } from './sheetStore.js';

const KEY_SCHOOL_NAME = 'school_name';
const KEY_LOGO_DATA_URL = 'logo_data_url';

function validateLogoDataUrl(logoDataUrl: string | null): string | null {
  if (logoDataUrl === null || logoDataUrl.trim() === '') {
    return null;
  }
  const trimmed = logoDataUrl.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'รูปแบบรูปภาพโลโก้ไม่ถูกต้อง (รองรับ PNG, JPG, WebP, GIF, SVG)',
    );
  }
  if (trimmed.length > SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ขนาดไฟล์โลโก้ใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาใช้รูปที่เล็กลง',
    );
  }
  return trimmed;
}

export function createSchoolProfileService(ctx: ServiceContext) {
  const upsertSetting = (key: string, value: string, nowIso: string) => {
    const updated = ctx.store.updateRows(
      'Settings',
      (row) => row.key === key,
      (row) => ({ ...row, value, updated_at: nowIso }),
    );
    if (updated === 0) {
      ctx.store.appendRows('Settings', [{ key, value, updated_at: nowIso }]);
    }
  };

  return {
    getSchoolProfile(): SchoolProfile {
      return ctx.store.withLock(() => {
        if (!ctx.store.listSheets().includes('Settings')) {
          return { schoolName: '', logoDataUrl: null };
        }
        const rows = ctx.store.getRows('Settings');
        const schoolName =
          rows.find((r) => r.key === KEY_SCHOOL_NAME)?.value ?? '';
        const rawLogo =
          rows.find((r) => r.key === KEY_LOGO_DATA_URL)?.value ?? '';
        return {
          schoolName,
          logoDataUrl: rawLogo.trim() ? rawLogo : null,
        };
      });
    },

    updateSchoolProfile(input: UpdateSchoolProfileInput): SchoolProfile {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        ctx.store.ensureSheet('Settings', SHEET_HEADERS.Settings);

        const schoolName = input.schoolName.trim();
        const logoDataUrl = validateLogoDataUrl(input.logoDataUrl);
        const nowIso = ctx.clock.now().toISOString();

        upsertSetting(KEY_SCHOOL_NAME, schoolName, nowIso);
        upsertSetting(KEY_LOGO_DATA_URL, logoDataUrl ?? '', nowIso);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_SCHOOL_PROFILE',
          'Settings',
          { schoolName, hasLogo: Boolean(logoDataUrl) },
          nowIso,
        );

        return { schoolName, logoDataUrl };
      });
    },
  };
}
