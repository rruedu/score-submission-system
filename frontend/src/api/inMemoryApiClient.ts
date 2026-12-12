import {
  ApiError,
  type ApiClient,
  type AuthenticatedUser,
  type UserRole,
} from '@shared/index.js';

export interface SeedAccount {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: UserRole;
  active?: boolean;
}

export function createInMemoryApiClient(
  seedAccounts: readonly SeedAccount[] = [],
): ApiClient {
  const accounts = new Map<string, SeedAccount & { active: boolean }>();
  for (const account of seedAccounts) {
    accounts.set(account.username, {
      ...account,
      active: account.active ?? true,
    });
  }

  const sessions = new Map<string, string>();
  let tokenCounter = 0;

  const requireAccountByToken = (token: string) => {
    const username = sessions.get(token);
    if (!username) {
      throw new ApiError('UNAUTHORIZED', 'เซสชันไม่ถูกต้องหรือหมดอายุ');
    }
    const account = accounts.get(username);
    if (!account) {
      throw new ApiError('UNAUTHORIZED', 'ไม่พบบัญชีผู้ใช้');
    }
    if (!account.active) {
      throw new ApiError('ACCOUNT_DISABLED', 'บัญชีนี้ถูกปิดการใช้งาน');
    }
    return account;
  };

  const toUser = (account: SeedAccount): AuthenticatedUser => ({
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
      sessions.set(token, account.username);
      return {
        token,
        expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
        user: toUser(account),
      };
    },

    async getSession(token) {
      return toUser(requireAccountByToken(token));
    },

    async logout(token) {
      sessions.delete(token);
    },

    async changePassword(input) {
      const account = requireAccountByToken(input.token);
      if (account.password !== input.currentPassword) {
        throw new ApiError('INVALID_CREDENTIALS', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
      }
      if (input.newPassword.length < 6) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร',
        );
      }
      account.password = input.newPassword;
    },
  };
}
