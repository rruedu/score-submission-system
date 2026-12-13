import {
  ACTION_NAMES,
  ApiError,
  type ActionName,
  type ApiClient,
} from '@shared/index.js';

const UNGUARDED_ACTIONS = new Set<ActionName>([
  'getSchoolProfile',
  'login',
  'logout',
  'getSession',
  'studentLogin',
  'studentGetSession',
]);

export function isSessionInvalidError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.code === 'UNAUTHORIZED' || error.code === 'ACCOUNT_DISABLED')
  );
}

export function withSessionExpiryGuard(
  base: ApiClient,
  onSessionExpired: (error: ApiError) => void,
): ApiClient {
  const guarded = {} as Record<ActionName, unknown>;

  for (const action of ACTION_NAMES) {
    if (UNGUARDED_ACTIONS.has(action)) {
      guarded[action] = base[action];
      continue;
    }

    guarded[action] = async (...args: unknown[]) => {
      try {
        return await (
          base[action] as (...callArgs: unknown[]) => Promise<unknown>
        )(...args);
      } catch (error) {
        if (isSessionInvalidError(error)) {
          onSessionExpired(error);
        }
        throw error;
      }
    };
  }

  return guarded as unknown as ApiClient;
}
