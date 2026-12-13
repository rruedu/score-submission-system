import {
  AUTH_LIMITS,
  ApiError,
  type AccountRole,
  type AuthenticatedAccount,
} from '@shared/index.js';
import type {
  CacheStore,
  Clock,
  CryptoProvider,
  SecretStore,
} from './ports.js';
import type { SheetRow, SheetStore } from './sheetStore.js';

export interface ServiceContext {
  store: SheetStore;
  crypto: CryptoProvider;
  clock: Clock;
  cache: CacheStore;
  secrets: SecretStore;
}

export function hashPassword(
  crypto: CryptoProvider,
  salt: string,
  password: string,
): string {
  return crypto.sha256Hex(`${salt}:${password}`);
}

export function toAuthenticatedAccount(row: SheetRow): AuthenticatedAccount {
  return {
    id: row.user_id ?? '',
    username: row.username ?? '',
    fullName: row.full_name ?? '',
    role: row.role === 'admin' ? 'admin' : ('teacher' satisfies AccountRole),
  };
}

export function requireAuthenticatedRow(
  ctx: ServiceContext,
  token: string,
): SheetRow {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    throw new ApiError('UNAUTHORIZED', 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  }

  const tokenHash = ctx.crypto.sha256Hex(trimmedToken);
  const sessionRow = ctx.store
    .getRows('Sessions')
    .find((row) => row.token_hash === tokenHash);

  if (!sessionRow) {
    throw new ApiError('UNAUTHORIZED', 'เซสชันไม่ถูกต้องหรือหมดอายุ');
  }

  const nowMs = ctx.clock.now().getTime();
  const expiresMs = Date.parse(sessionRow.expires_at ?? '');
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    ctx.store.deleteRows('Sessions', (row) => row.token_hash === tokenHash);
    throw new ApiError('UNAUTHORIZED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  }

  const accountRow = ctx.store
    .getRows('Users')
    .find((row) => row.user_id === sessionRow.user_id);

  if (!accountRow) {
    throw new ApiError('UNAUTHORIZED', 'ไม่พบข้อมูลบัญชี');
  }
  if (accountRow.status !== 'active') {
    throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
  }

  return accountRow;
}

export function requireAdminRow(ctx: ServiceContext, token: string): SheetRow {
  const accountRow = requireAuthenticatedRow(ctx, token);
  if (accountRow.role !== 'admin') {
    throw new ApiError('FORBIDDEN', 'เฉพาะแอดมินเท่านั้นที่ดำเนินการนี้ได้');
  }
  return accountRow;
}

export function validatePasswordStrength(password: string): void {
  if (password.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
    throw new ApiError(
      'VALIDATION_ERROR',
      `รหัสผ่านต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
    );
  }
}

export function appendAuditLog(
  ctx: ServiceContext,
  actorUserId: string,
  actionType: string,
  targetEntityId: string,
  summary: Record<string, unknown>,
  nowIso: string,
): void {
  ctx.store.appendRows('AuditLogs', [
    {
      log_id: ctx.crypto.randomId(),
      actor_user_id: actorUserId,
      action_type: actionType,
      target_entity_id: targetEntityId,
      summary_json: JSON.stringify(summary),
      created_at: nowIso,
    },
  ]);
}
