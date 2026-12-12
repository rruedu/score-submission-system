import {
  AUTH_LIMITS,
  ApiError,
  type AccountRole,
  type AuthenticatedAccount,
  type LoginResult,
} from '@shared/index.js';
import type { Clock, CryptoProvider } from './ports.js';
import {
  SHEET_HEADERS,
  type SheetName,
  type SheetRow,
  type SheetStore,
} from './sheetStore.js';

export interface SetupWorkbookInput {
  initialAdminUsername: string;
  initialAdminPassword: string;
  initialAdminFullName: string;
}

export interface SetupWorkbookResult {
  adminCreated: boolean;
}

export interface Backend {
  setupWorkbook(input: SetupWorkbookInput): SetupWorkbookResult;
  login(input: { username: string; password: string }): LoginResult;
  getSession(token: string): AuthenticatedAccount;
  logout(token: string): void;
  changePassword(input: {
    token: string;
    currentPassword: string;
    newPassword: string;
  }): void;
}

export function createBackend(
  store: SheetStore,
  crypto: CryptoProvider,
  clock: Clock,
): Backend {
  const hashPassword = (salt: string, password: string): string =>
    crypto.sha256Hex(`${salt}:${password}`);

  const toAuthenticatedAccount = (row: SheetRow): AuthenticatedAccount => ({
    id: row.user_id ?? '',
    username: row.username ?? '',
    fullName: row.full_name ?? '',
    role: row.role === 'admin' ? 'admin' : ('teacher' satisfies AccountRole),
  });

  const requireAuthenticatedRow = (token: string): SheetRow => {
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      throw new ApiError('UNAUTHORIZED', 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    }

    const tokenHash = crypto.sha256Hex(trimmedToken);
    const sessionRow = store
      .getRows('Sessions')
      .find((row) => row.token_hash === tokenHash);

    if (!sessionRow) {
      throw new ApiError('UNAUTHORIZED', 'เซสชันไม่ถูกต้องหรือหมดอายุ');
    }

    const nowMs = clock.now().getTime();
    const expiresMs = Date.parse(sessionRow.expires_at ?? '');
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      store.deleteRows('Sessions', (row) => row.token_hash === tokenHash);
      throw new ApiError('UNAUTHORIZED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }

    const accountRow = store
      .getRows('Users')
      .find((row) => row.user_id === sessionRow.user_id);

    if (!accountRow) {
      throw new ApiError('UNAUTHORIZED', 'ไม่พบข้อมูลบัญชี');
    }
    if (accountRow.status !== 'active') {
      throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
    }

    return accountRow;
  };

  return {
    setupWorkbook(input) {
      return store.withLock(() => {
        for (const sheetName of Object.keys(SHEET_HEADERS) as SheetName[]) {
          store.ensureSheet(sheetName, SHEET_HEADERS[sheetName]);
        }

        const existingAdmins = store
          .getRows('Users')
          .filter((row) => row.role === 'admin');
        if (existingAdmins.length > 0) {
          return { adminCreated: false };
        }

        const nowIso = clock.now().toISOString();
        const salt = crypto.randomHex(16);
        const passwordHash = hashPassword(salt, input.initialAdminPassword);

        store.appendRows('Users', [
          {
            user_id: crypto.randomId(),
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

    login(input) {
      return store.withLock(() => {
        const username = input.username.trim();
        const accountRow = store
          .getRows('Users')
          .find((row) => row.username === username);

        if (!accountRow) {
          throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        }

        const expectedHash = hashPassword(accountRow.salt ?? '', input.password);
        if (expectedHash !== accountRow.password_hash) {
          throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        }
        if (accountRow.status !== 'active') {
          throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
        }

        const now = clock.now();
        const expiresAt = new Date(
          now.getTime() + AUTH_LIMITS.SESSION_DURATION_MS,
        ).toISOString();
        const rawToken = crypto.randomHex(32);

        store.appendRows('Sessions', [
          {
            token_hash: crypto.sha256Hex(rawToken),
            user_id: accountRow.user_id ?? '',
            expires_at: expiresAt,
            created_at: now.toISOString(),
          },
        ]);

        return {
          token: rawToken,
          expiresAt,
          account: toAuthenticatedAccount(accountRow),
        };
      });
    },

    getSession(token) {
      return store.withLock(() =>
        toAuthenticatedAccount(requireAuthenticatedRow(token)),
      );
    },

    logout(token) {
      store.withLock(() => {
        const trimmedToken = token.trim();
        if (!trimmedToken) {
          return;
        }
        const tokenHash = crypto.sha256Hex(trimmedToken);
        store.deleteRows('Sessions', (row) => row.token_hash === tokenHash);
      });
    },

    changePassword(input) {
      store.withLock(() => {
        const accountRow = requireAuthenticatedRow(input.token);
        const currentHash = hashPassword(
          accountRow.salt ?? '',
          input.currentPassword,
        );
        if (currentHash !== accountRow.password_hash) {
          throw new ApiError('INVALID_CREDENTIALS', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
        }
        if (input.newPassword.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
          throw new ApiError(
            'VALIDATION_ERROR',
            `รหัสผ่านใหม่ต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
          );
        }

        const nowIso = clock.now().toISOString();
        const nextSalt = crypto.randomHex(16);
        const nextHash = hashPassword(nextSalt, input.newPassword);

        store.updateRows(
          'Users',
          (row) => row.user_id === accountRow.user_id,
          (row) => ({
            ...row,
            salt: nextSalt,
            password_hash: nextHash,
            updated_at: nowIso,
          }),
        );

        store.appendRows('AuditLogs', [
          {
            log_id: crypto.randomId(),
            actor_user_id: accountRow.user_id ?? '',
            action_type: 'CHANGE_PASSWORD',
            target_entity_id: accountRow.user_id ?? '',
            summary_json: JSON.stringify({ username: accountRow.username }),
            created_at: nowIso,
          },
        ]);
      });
    },
  };
}
