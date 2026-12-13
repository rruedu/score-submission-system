import {
  ApiError,
  createApiClient,
  type ActionTransport,
  type ApiClient,
  type ApiResponse,
} from '@shared/index.js';

export function createHttpTransport(
  webAppUrl: string,
  fetchImpl: typeof fetch = fetch,
): ActionTransport {
  return {
    async invoke(action, payload) {
      const response = await fetchImpl(webAppUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({ action, payload }),
      });

      if (!response.ok) {
        throw new ApiError(
          'INTERNAL_ERROR',
          `การเชื่อมต่อเซิร์ฟเวอร์ล้มเหลว (${response.status})`,
        );
      }

      const result = (await response.json()) as ApiResponse<unknown>;
      if (!result.ok) {
        throw new ApiError(result.error.code, result.error.message);
      }
      return result.data as never;
    },
  };
}

export function createHttpApiClient(
  webAppUrl: string,
  fetchImpl: typeof fetch = fetch,
): ApiClient {
  return createApiClient(createHttpTransport(webAppUrl, fetchImpl));
}
