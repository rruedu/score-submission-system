import { ApiError } from '@shared/index.js';
import { describe, expect, it, vi } from 'vitest';
import {
  createHttpApiClient,
  subscribeApiRetry,
  type RetryNotice,
} from '../src/api/httpApiClient.js';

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

  it('retries transient network errors, HTTP 429, and HTTP 5xx with bounded exponential backoff + jitter', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              schoolName: 'โรงเรียนทดสอบ',
              logoDataUrl: null,
              directorName: '',
              directorTitle: 'ผู้อำนวยการสถานศึกษา',
            },
          }),
          { status: 200 },
        ),
      );

    const delays: number[] = [];
    const notices: Array<RetryNotice | null> = [];
    const randomValues = [0.5, 1.0, 0.0];
    let randomIndex = 0;

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 3,
        baseDelayMs: 400,
        maxDelayMs: 1200,
        delayImpl: async (ms) => {
          delays.push(ms);
        },
        randomImpl: () => randomValues[randomIndex++] ?? 0.5,
      },
    );
    const unsubscribe = subscribeApiRetry(api, (notice) => {
      notices.push(notice);
    });

    const profile = await api.getSchoolProfile();
    unsubscribe();

    expect(profile.schoolName).toBe('โรงเรียนทดสอบ');
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Attempt 1: base 400 * (0.5 + 0.5*0.5) = 300
    // Attempt 2: min(1200, 800) * (0.5 + 1.0*0.5) = 800
    // Attempt 3: min(1200, 1600) * (0.5 + 0.0*0.5) = 600 (bounded by maxDelayMs 1200)
    expect(delays).toEqual([300, 800, 600]);
    expect(delays.every((ms) => ms <= 1200)).toBe(true);

    expect(notices.map((n) => (n ? `${n.attempt}:${n.reason}` : null))).toEqual([
      '1:network',
      '2:http_429',
      '3:http_5xx',
      null,
    ]);
  });

  it('stops retrying after maxRetries and throws a Thai INTERNAL_ERROR while clearing retry state', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Too Many Requests', { status: 429 }));

    const delays: number[] = [];
    const notices: Array<RetryNotice | null> = [];
    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 2,
        baseDelayMs: 200,
        maxDelayMs: 1000,
        delayImpl: async (ms) => {
          delays.push(ms);
        },
        randomImpl: () => 1,
      },
    );
    subscribeApiRetry(api, (notice) => notices.push(notice));

    await expect(api.getSchoolProfile()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL_ERROR',
    } satisfies Partial<ApiError>);

    expect(fetchMock).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
    expect(delays).toEqual([200, 400]);
    expect(notices.at(-1)).toBeNull();
  });

  it('never retries domain ApiError responses or non-transient HTTP 4xx errors', async () => {
    const delayMock = vi.fn(async () => {});
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง',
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
              code: 'FORBIDDEN',
              message: 'ไม่มีสิทธิ์เข้าถึง',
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
              code: 'VALIDATION_ERROR',
              message: 'ข้อมูลไม่ถูกต้อง',
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }));

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 3,
        delayImpl: delayMock,
      },
    );

    await expect(
      api.studentLogin({ studentCode: '69001', password: 'wrong' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });

    await expect(api.studentGetSession('limited')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    await expect(
      api.studentChangePassword({ token: 'tok', newPassword: '123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(api.getSchoolProfile()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(delayMock).not.toHaveBeenCalled();
  });

  it('retries non-idempotent mutations on HTTP 429 but never blindly retries them on ambiguous network/5xx errors', async () => {
    const delayMock = vi.fn(async () => {});
    const fetchMock = vi
      .fn<typeof fetch>()
      // 1) studentChangePassword gets HTTP 429 -> retried once and succeeds
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              token: 'new-tok',
              expiresAt: '2026-12-31T00:00:00.000Z',
              student: {
                studentCode: '69001',
                fullName: 'นักเรียน',
                gradeLevel: 'ม.1',
                room: '1',
                seatNumber: 1,
                termId: 'term-1',
                termDisplayLabel: '1/2569',
                scope: 'active',
              },
            },
          }),
          { status: 200 },
        ),
      )
      // 2) studentChangePassword hits a network drop -> fails immediately without retrying
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      // 3) studentChangePassword hits HTTP 503 -> fails immediately without retrying
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 3,
        delayImpl: delayMock,
      },
    );

    const changed = await api.studentChangePassword({
      token: 'old-tok',
      newPassword: 'NewPass123',
    });
    expect(changed.token).toBe('new-tok');
    expect(delayMock).toHaveBeenCalledTimes(1);

    await expect(
      api.studentChangePassword({ token: 'new-tok', newPassword: 'Another99' }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });

    await expect(
      api.studentChangePassword({ token: 'new-tok', newPassword: 'Another99' }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(delayMock).toHaveBeenCalledTimes(1);
  });

  it('retries GAS HTTP 200 HTML throttle pages and omits (200) if retries exhaust', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('<html><body>Too many simultaneous invocations</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      );

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      {
        fetchImpl: fetchMock,
        maxRetries: 1,
        delayImpl: async () => {},
      },
    );

    await expect(api.getSchoolProfile()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'เซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('invokes fetch without binding it to the options object (prevents browser Illegal invocation)', async () => {
    function strictBrowserFetch(
      this: unknown,
    ): Promise<Response> {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              schoolName: 'โรงเรียนทดสอบ',
              logoDataUrl: null,
              directorName: '',
              directorTitle: 'ผู้อำนวยการสถานศึกษา',
            },
          }),
          { status: 200 },
        ),
      );
    }

    const api = createHttpApiClient(
      'https://script.google.com/macros/s/demo/exec',
      { fetchImpl: strictBrowserFetch as typeof fetch },
    );

    const profile = await api.getSchoolProfile();
    expect(profile.schoolName).toBe('โรงเรียนทดสอบ');
  });
});
