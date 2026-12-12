import {
  AUTH_LIMITS,
  ApiError,
  type AccountRole,
  type ApiClient,
  type AuthenticatedAccount,
} from '@shared/index.js';

export interface SeedAccount {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: AccountRole;
  active?: boolean;
}

export interface InMemoryApiOptions {
  now?: () => number;
}

export function createInMemoryApiClient(
  seedAccounts: readonly SeedAccount[] = [],
  options: InMemoryApiOptions = {},
): ApiClient {
  const now = options.now ?? (() => Date.now());
  const accounts = new Map<string, SeedAccount & { active: boolean }>();
  for (const account of seedAccounts) {
    accounts.set(account.username, {
      ...account,
      active: account.active ?? true,
    });
  }

  const sessions = new Map<string, { username: string; expiresAtMs: number }>();
  let tokenCounter = 0;

  const requireAccountByToken = (token: string) => {
    const session = sessions.get(token);
    if (!session) {
      throw new ApiError('UNAUTHORIZED', 'เซสชันไม่ถูกต้องหรือหมดอายุ');
    }
    if (session.expiresAtMs <= now()) {
      sessions.delete(token);
      throw new ApiError('UNAUTHORIZED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }

    const account = accounts.get(session.username);
    if (!account) {
      throw new ApiError('UNAUTHORIZED', 'ไม่พบข้อมูลบัญชี');
    }
    if (!account.active) {
      throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
    }
    return account;
  };

  const toAccount = (account: SeedAccount): AuthenticatedAccount => ({
    id: account.id,
    username: account.username,
    fullName: account.fullName,
    role: account.role,
  });

  return {
    async login(input) {
      const account = accounts.get(input.username.trim());
      if (!account || account.password !== input.password) {
        throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      if (!account.active) {
        throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
      }
      tokenCounter += 1;
      const token = `mem_token_${tokenCounter}`;
      const expiresAtMs = now() + AUTH_LIMITS.SESSION_DURATION_MS;
      sessions.set(token, { username: account.username, expiresAtMs });
      return {
        token,
        expiresAt: new Date(expiresAtMs).toISOString(),
        account: toAccount(account),
      };
    },

    async getSession(token) {
      return toAccount(requireAccountByToken(token));
    },

    async logout(token) {
      sessions.delete(token);
    },

    async changePassword(input) {
      const account = requireAccountByToken(input.token);
      if (account.password !== input.currentPassword) {
        throw new ApiError('INVALID_CREDENTIALS', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
      }
      if (input.newPassword.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
        throw new ApiError(
          'VALIDATION_ERROR',
          `รหัสผ่านใหม่ต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`,
        );
      }
      account.password = input.newPassword;
    },
  };
}
