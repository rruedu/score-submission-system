import {
  ApiError,
  validateSignatureDataUrl,
  type SignatureDirectory,
  type TeacherSignatureEntry,
  type UpdateDirectorSignatureInput,
  type UpdateMySignatureInput,
  type UpdateTeacherSignatureInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';

const KEY_DIRECTOR_SIGNATURE = 'director_signature_data_url';

export function createSignatureService(ctx: ServiceContext) {
  const upsertTeacherSignatureRow = (
    userId: string,
    signatureDataUrl: string | null,
    nowIso: string,
  ) => {
    ctx.store.upsertRows('TeacherSignatures', ['user_id'], [
      {
        user_id: userId,
        signature_data_url: signatureDataUrl ?? '',
        updated_at: nowIso,
      },
    ]);
  };

  return {
    getSignatureDirectory(token: string): SignatureDirectory {
      requireAuthenticatedRow(ctx, token);

      const rawDirectorSig =
        ctx.store
          .getRowsOrEmpty('Settings')
          .find((r) => r.key === KEY_DIRECTOR_SIGNATURE)?.value ?? '';
      const directorSignatureDataUrl = rawDirectorSig.trim()
        ? rawDirectorSig.trim()
        : null;

      const signatureByUserId = new Map<string, string | null>();
      for (const row of ctx.store.getRowsOrEmpty('TeacherSignatures')) {
        const uid = row.user_id ?? '';
        const raw = (row.signature_data_url ?? '').trim();
        if (uid) {
          signatureByUserId.set(uid, raw || null);
        }
      }

      const teachers: TeacherSignatureEntry[] = ctx.store
        .getRows('Users')
        .filter((u) => u.role === 'teacher')
        .map((u) => {
          const teacherId = u.user_id ?? '';
          return {
            teacherId,
            fullName: u.full_name ?? '',
            status: (u.status === 'disabled' ? 'disabled' : 'active') as
              | 'active'
              | 'disabled',
            signatureDataUrl: signatureByUserId.get(teacherId) ?? null,
          };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'));

      return {
        directorSignatureDataUrl,
        teachers,
      };
    },

    updateMySignature(
      input: UpdateMySignatureInput,
    ): { signatureDataUrl: string | null } {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const signatureDataUrl = validateSignatureDataUrl(
          input.signatureDataUrl,
        );
        const nowIso = ctx.clock.now().toISOString();
        const userId = accountRow.user_id ?? '';

        upsertTeacherSignatureRow(userId, signatureDataUrl, nowIso);
        appendAuditLog(
          ctx,
          userId,
          'UPDATE_MY_SIGNATURE',
          userId,
          { hasSignature: Boolean(signatureDataUrl) },
          nowIso,
        );

        return { signatureDataUrl };
      });
    },

    updateTeacherSignature(
      input: UpdateTeacherSignatureInput,
    ): TeacherSignatureEntry {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const target = ctx.store
          .getRows('Users')
          .find(
            (u) => u.user_id === input.teacherId && u.role === 'teacher',
          );
        if (!target) {
          throw new ApiError('NOT_FOUND', 'ไม่พบบัญชีครูที่ต้องการแก้ไขลายเซ็น');
        }

        const signatureDataUrl = validateSignatureDataUrl(
          input.signatureDataUrl,
        );
        const nowIso = ctx.clock.now().toISOString();
        const teacherId = target.user_id ?? '';

        upsertTeacherSignatureRow(teacherId, signatureDataUrl, nowIso);
        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_TEACHER_SIGNATURE',
          teacherId,
          { hasSignature: Boolean(signatureDataUrl) },
          nowIso,
        );

        return {
          teacherId,
          fullName: target.full_name ?? '',
          status: target.status === 'disabled' ? 'disabled' : 'active',
          signatureDataUrl,
        };
      });
    },

    updateDirectorSignature(
      input: UpdateDirectorSignatureInput,
    ): { directorSignatureDataUrl: string | null } {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const signatureDataUrl = validateSignatureDataUrl(
          input.signatureDataUrl,
        );
        const nowIso = ctx.clock.now().toISOString();

        ctx.store.upsertRows('Settings', ['key'], [
          {
            key: KEY_DIRECTOR_SIGNATURE,
            value: signatureDataUrl ?? '',
            updated_at: nowIso,
          },
        ]);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'UPDATE_DIRECTOR_SIGNATURE',
          'Settings',
          { hasSignature: Boolean(signatureDataUrl) },
          nowIso,
        );

        return { directorSignatureDataUrl: signatureDataUrl };
      });
    },
  };
}
