import {
  DEFAULT_DIRECTOR_TITLE,
  validateSchoolLogoDataUrl,
  type SchoolProfile,
  type UpdateSchoolProfileInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  type ServiceContext,
} from './context.js';

const KEY_SCHOOL_NAME = 'school_name';
const KEY_LOGO_DATA_URL = 'logo_data_url';
const KEY_DIRECTOR_NAME = 'director_name';
const KEY_DIRECTOR_TITLE = 'director_title';

export function createSchoolProfileService(ctx: ServiceContext) {
  return {
    getSchoolProfile(): SchoolProfile {
      const rows = ctx.store.getRowsOrEmpty('Settings');
      const byKey = new Map(rows.map((r) => [r.key ?? '', r.value ?? '']));
      const schoolName = byKey.get(KEY_SCHOOL_NAME) ?? '';
      const rawLogo = byKey.get(KEY_LOGO_DATA_URL) ?? '';
      const directorName = byKey.get(KEY_DIRECTOR_NAME) ?? '';
      const rawDirectorTitle = byKey.get(KEY_DIRECTOR_TITLE) ?? '';

      return {
        schoolName,
        logoDataUrl: rawLogo.trim() ? rawLogo : null,
        directorName: directorName.trim(),
        directorTitle: rawDirectorTitle.trim() || DEFAULT_DIRECTOR_TITLE,
      };
    },

    updateSchoolProfile(input: UpdateSchoolProfileInput): SchoolProfile {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);

        const schoolName = input.schoolName.trim();
        const logoDataUrl = validateSchoolLogoDataUrl(input.logoDataUrl);
        const directorName = (input.directorName ?? '').trim();
        const directorTitle =
          (input.directorTitle ?? '').trim() || DEFAULT_DIRECTOR_TITLE;
        const nowIso = ctx.clock.now().toISOString();

        ctx.store.upsertRows('Settings', ['key'], [
          { key: KEY_SCHOOL_NAME, value: schoolName, updated_at: nowIso },
          {
            key: KEY_LOGO_DATA_URL,
            value: logoDataUrl ?? '',
            updated_at: nowIso,
          },
          { key: KEY_DIRECTOR_NAME, value: directorName, updated_at: nowIso },
          { key: KEY_DIRECTOR_TITLE, value: directorTitle, updated_at: nowIso },
        ]);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_SCHOOL_SETTINGS',
          'Settings',
          {
            schoolName,
            hasLogo: Boolean(logoDataUrl),
            directorName,
            directorTitle,
          },
          nowIso,
        );

        return { schoolName, logoDataUrl, directorName, directorTitle };
      });
    },
  };
}
