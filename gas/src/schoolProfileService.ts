import {
  validateSchoolLogoDataUrl,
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
        const logoDataUrl = validateSchoolLogoDataUrl(input.logoDataUrl);
        const nowIso = ctx.clock.now().toISOString();

        upsertSetting(KEY_SCHOOL_NAME, schoolName, nowIso);
        upsertSetting(KEY_LOGO_DATA_URL, logoDataUrl ?? '', nowIso);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_SCHOOL_SETTINGS',
          'Settings',
          { schoolName, hasLogo: Boolean(logoDataUrl) },
          nowIso,
        );

        return { schoolName, logoDataUrl };
      });
    },
  };
}
