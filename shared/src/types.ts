export type AccountRole = 'admin' | 'teacher';

export const AUTH_LIMITS = {
  SESSION_DURATION_MS: 12 * 60 * 60 * 1000,
  MIN_PASSWORD_LENGTH: 6,
} as const;

export interface AuthenticatedAccount {
  id: string;
  username: string;
  fullName: string;
  role: AccountRole;
}

export interface LoginResult {
  token: string;
  expiresAt: string;
  account: AuthenticatedAccount;
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_DISABLED'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR';

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorPayload };
