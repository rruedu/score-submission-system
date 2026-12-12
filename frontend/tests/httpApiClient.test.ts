import { ApiError } from '@shared/index.js';
import { describe, expect, it, vi } from 'vitest';
import { createHttpApiClient } from '../src/api/httpApiClient.js';

describe('createHttpApiClient', () => {
  it('sends POST requests with text/plain Content-Type and maps ApiError payloads', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              token: 'tok-123',
              expiresAt: '2026-12-13T00:00:00.000Z',
              account: {
                id: 'u1',
                username: 'admin',
                fullName: 'ฝ่ายวิชาการ',
                role: 'admin',
              },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: 'UNAUTHORIZED',
              message: 'เซสชันหมดอายุ',
            },
          }),
          { status: 200 },
        ),
      );

    const api = createHttpApiClient('https://script.google.com/macros/s/demo/exec', fetchMock);

    const result = await api.login({ username: 'admin', password: 'secret' });
    expect(result.token).toBe('tok-123');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://script.google.com/macros/s/demo/exec',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'login',
          payload: { username: 'admin', password: 'secret' },
        }),
      }),
    );

    await expect(api.getSession('expired')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'UNAUTHORIZED',
    } satisfies Partial<ApiError>);
  });
});
