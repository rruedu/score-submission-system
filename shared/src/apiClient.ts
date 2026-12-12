import type { AuthenticatedAccount, LoginResult } from './types.js';

export interface LoginInput {
  username: string;
  password: string;
}

export interface ChangePasswordInput {
  token: string;
  currentPassword: string;
  newPassword: string;
}

export interface ApiClient {
  login(input: LoginInput): Promise<LoginResult>;
  getSession(token: string): Promise<AuthenticatedAccount>;
  logout(token: string): Promise<void>;
  changePassword(input: ChangePasswordInput): Promise<void>;
}
