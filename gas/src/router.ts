import { ApiError, type ApiResponse } from '@shared/index.js';
import type { Backend } from './backend.js';

export interface ActionEnvelope {
  action: string;
  payload?: Record<string, unknown>;
}

const requireString = (
  payload: Record<string, unknown>,
  key: string,
): string => {
  const value = payload[key];
  if (typeof value !== 'string') {
    throw new ApiError('VALIDATION_ERROR', `Missing or invalid field: ${key}`);
  }
  return value;
};

export function handleAction(
  backend: Backend,
  envelope: ActionEnvelope,
): ApiResponse<unknown> {
  try {
    const payload = envelope.payload ?? {};

    switch (envelope.action) {
      case 'login':
        return {
          ok: true,
          data: backend.login({
            username: requireString(payload, 'username'),
            password: requireString(payload, 'password'),
          }),
        };
      case 'getSession':
        return {
          ok: true,
          data: backend.getSession(requireString(payload, 'token')),
        };
      case 'logout':
        backend.logout(requireString(payload, 'token'));
        return { ok: true, data: null };
      case 'changePassword':
        backend.changePassword({
          token: requireString(payload, 'token'),
          currentPassword: requireString(payload, 'currentPassword'),
          newPassword: requireString(payload, 'newPassword'),
        });
        return { ok: true, data: null };
      default:
        throw new ApiError('NOT_FOUND', `Unknown action: ${envelope.action}`);
    }
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        error: { code: error.code, message: error.message },
      };
    }
    return {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'เกิดข้อผิดพลาดภายในระบบ',
      },
    };
  }
}
