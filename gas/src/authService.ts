import {
  AUTH_LIMITS,
  ApiError,
  type AuthenticatedAccount,
  type LoginResult,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAuthenticatedRow,
  toAuthenticatedAccount,
  validatePasswordStrength,
  type ServiceContext,
} from './context.js';
import { runWithLoginLockout } from './loginLockout.js';
import {
  mintPasswordCredential,
  verifyPasswordCredential,
} from './passwordCredentials.js';
import { INITIAL_WORKBOOK_SHEETS, SHEET_HEADERS } from './sheetStore.js';

const STAFF_LOCKOUT_POLICY = {
  maxFailedAttempts: AUTH_LIMITS.MAX_FAILED_ATTEMPTS,
  lockoutDurationSeconds: AUTH_LIMITS.LOCKOUT_DURATION_SECONDS,
  invalidCredentialsMessage: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
} as const;

export interface SetupWorkbookInput {
  initialAdminUsername: string;
  initialAdminPassword: string;
  initialAdminFullName: string;
}

export interface SetupWorkbookResult {
  adminCreated: boolean;
}

export function createAuthService(ctx: ServiceContext) {
  return {
    setupWorkbook(input: SetupWorkbookInput): SetupWorkbookResult {
      return ctx.store.withLock(() => {
        for (const sheetName of INITIAL_WORKBOOK_SHEETS) {
          ctx.store.ensureSheet(sheetName, SHEET_HEADERS[sheetName]);
        }

        const existingAdmins = ctx.store
          .getRows('Users')
          .filter((row) => row.role === 'admin');
        if (existingAdmins.length > 0) {
          return { adminCreated: false };
        }

        const nowIso = ctx.clock.now().toISOString();
        const { salt, passwordHash } = mintPasswordCredential(
          ctx.crypto,
          input.initialAdminPassword,
        );

        ctx.store.appendRows('Users', [
          {
            user_id: ctx.crypto.randomId(),
            username: input.initialAdminUsername.trim(),
            salt,
            password_hash: passwordHash,
            full_name: input.initialAdminFullName.trim(),
            role: 'admin',
            status: 'active',
            created_at: nowIso,
            updated_at: nowIso,
          },
        ]);

        return { adminCreated: true };
      });
    },

    login(input: { username: string; password: string }): LoginResult {
      const username = input.username.trim();
      if (!username || !input.password) {
        throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }

      const accountRow = runWithLoginLockout(
        ctx,
        'staff',
        username,
        STAFF_LOCKOUT_POLICY,
        (_nowMs, rejectCredentials) => {
          const found = ctx.store
            .getRows('Users')
            .find((row) => row.username === username);
          const valid = verifyPasswordCredential(
            ctx.crypto,
            found
              ? {
                  salt: found.salt ?? '',
                  passwordHash: found.password_hash ?? '',
                }
              : undefined,
            input.password,
          );
          if (!found || !valid) {
            return rejectCredentials();
          }
          return found;
        },
      );

      if (accountRow.status !== 'active') {
        throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
      }

      return ctx.store.withLock(() => {
        const currentRow = ctx.store
          .getRows('Users')
          .find((row) => row.user_id === accountRow.user_id);
        if (!currentRow || currentRow.status !== 'active') {
          throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
        }

        const now = ctx.clock.now();
        const nowMs = now.getTime();
        ctx.store.deleteRows('Sessions', (row) => {
          const expiresMs = Date.parse(row.expires_at ?? '');
          return !Number.isFinite(expiresMs) || expiresMs <= nowMs;
        });

        const expiresAt = new Date(
          nowMs + AUTH_LIMITS.SESSION_DURATION_MS,
        ).toISOString();
        const rawToken = ctx.crypto.randomHex(32);

        ctx.store.appendRows('Sessions', [
          {
            token_hash: ctx.crypto.sha256Hex(rawToken),
            user_id: currentRow.user_id ?? '',
            expires_at: expiresAt,
            created_at: now.toISOString(),
          },
        ]);

        return {
          token: rawToken,
          expiresAt,
          account: toAuthenticatedAccount(currentRow),
        };
      });
    },

    getSession(token: string): AuthenticatedAccount {
      return toAuthenticatedAccount(requireAuthenticatedRow(ctx, token));
    },

    logout(token: string): void {
      ctx.store.withLock(() => {
        const trimmedToken = token.trim();
        if (!trimmedToken) {
          return;
        }
        const tokenHash = ctx.crypto.sha256Hex(trimmedToken);
        ctx.store.deleteRows('Sessions', (row) => row.token_hash === tokenHash);
      });
    },

    changePassword(input: {
      token: string;
      currentPassword: string;
      newPassword: string;
    }): void {
      ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, input.token);
        const currentValid = verifyPasswordCredential(
          ctx.crypto,
          {
            salt: accountRow.salt ?? '',
            passwordHash: accountRow.password_hash ?? '',
          },
          input.currentPassword,
        );
        if (!currentValid) {
          throw new ApiError('INVALID_CREDENTIALS', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
        }
        validatePasswordStrength(input.newPassword);

        const nowIso = ctx.clock.now().toISOString();
        const { salt: nextSalt, passwordHash: nextHash } =
          mintPasswordCredential(ctx.crypto, input.newPassword);

        const currentTokenHash = ctx.crypto.sha256Hex(input.token.trim());
        ctx.store.updateRows(
          'Users',
          (row) => row.user_id === accountRow.user_id,
          (row) => ({
            ...row,
            salt: nextSalt,
            password_hash: nextHash,
            updated_at: nowIso,
          }),
        );

        ctx.store.deleteRows(
          'Sessions',
          (row) =>
            row.user_id === accountRow.user_id &&
            row.token_hash !== currentTokenHash,
        );

        appendAuditLog(
          ctx,
          accountRow.user_id ?? '',
          'CHANGE_PASSWORD',
          accountRow.user_id ?? '',
          { username: accountRow.username },
          nowIso,
        );
      });
    },
  };
}
